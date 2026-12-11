/**
 * Garmin's daily VO2 max (/metrics-service/metrics/maxmet/daily/{start}/{end})
 * and fitness age, for get_fitness, get_readiness and summarize_wellness.
 *
 * Garmin answers with one entry per day that has a reading, oldest first:
 * `{ generic: Part | null, cycling: Part | null }`. `generic` is running and
 * walking; `cycling` is rides with heart rate and power. Readings from before
 * about 2024 have sport/subSport INVALID but valid values. The `sport` query
 * filter drops those INVALID readings, so it is never sent: we fetch
 * unfiltered and split the two series here.
 */

import { GarminApiError, type GarminClient } from "./garmin.ts";
import { weekStart } from "./periods.ts";
import { addDays, daysBetween, mapLimit } from "./ranges.ts";
import { isObj, num, type Raw, round } from "./util.ts";

export const VO2MAX_PATH = (start: string, end: string) => `/metrics-service/metrics/maxmet/daily/${start}/${end}`;
export const FITNESS_AGE_PATH = (date: string) => `/fitnessage-service/fitnessage/v2/${date}`;
/**
 * The requests that cover `start`..`end`: one per calendar year it touches,
 * the whole year (at most 366 days, which Garmin accepts; 367+ is a 400), so a
 * past year is the same request, and cache entry, whatever range asked for
 * it. The current year runs to `today`; years after it aren't requested.
 */
export function vo2Chunks(start: string, end: string, today: string): [string, string][] {
	const out: [string, string][] = [];
	for (let y = Number(start.slice(0, 4)); y <= Number(end.slice(0, 4)); y++) {
		const first = `${y}-01-01`;
		const last = `${y}-12-31` < today ? `${y}-12-31` : today;
		if (first <= last) out.push([first, last]);
	}
	return out;
}
/** Readings this many days old won't change (same rule as the other wellness data). */
const SETTLED_AFTER_DAYS = 3;
const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;
const CONCURRENCY = 4;

export type Vo2Series = "generic" | "cycling";
export const VO2_SERIES: readonly Vo2Series[] = ["generic", "cycling"];

/** One reading. `value` is Garmin's precise figure; `garmin_value` the whole number Connect shows. */
export interface Vo2Reading {
	series: Vo2Series;
	date: string;
	value: number;
	garmin_value?: number;
	sport?: string;
	subSport?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** One part of an entry; undefined if it isn't one. */
function parsePart(p: unknown, series: Vo2Series): Vo2Reading | undefined {
	if (!isObj(p) || typeof p.calendarDate !== "string" || !DATE.test(p.calendarDate)) return undefined;
	const value = num(p.vo2MaxPreciseValue);
	if (value === undefined) return undefined;
	return {
		series,
		date: p.calendarDate,
		value,
		// Garmin rounds this from a value it doesn't return: kept as given, never derived.
		garmin_value: num(p.vo2MaxValue),
		sport: typeof p.sport === "string" ? p.sport : undefined,
		subSport: typeof p.subSport === "string" ? p.subSport : undefined,
	};
}

/**
 * Reads Garmin's reply into readings (both series, by date then series).
 * Undefined if the reply isn't the expected list, so it's never cached.
 */
export function parseVo2Max(raw: unknown): Vo2Reading[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const out: Vo2Reading[] = [];
	for (const entry of raw) {
		if (!isObj(entry)) return undefined;
		for (const series of VO2_SERIES) {
			const part = entry[series];
			if (part === null || part === undefined) continue;
			const r = parsePart(part, series);
			if (!r) return undefined;
			out.push(r);
		}
	}
	return out.sort((a, b) => a.date.localeCompare(b.date) || a.series.localeCompare(b.series));
}

export interface Vo2Load {
	/** Garmin's entries in the range, as sent (for detail='full'). */
	entries: unknown[];
	readings: Vo2Reading[];
	/** Chunks that failed, "start..end: reason". */
	failed: string[];
}

/**
 * VO2 max readings from `start` to `end`, fetched a calendar year at a time
 * in parallel and trimmed to the range. A year whose last day is settled (3+
 * days before `today`) is cached for 7 days, but only once it parses: a
 * malformed reply is never kept. So only the current year is re-fetched day
 * to day. A failed year is listed in `failed`; only when every one fails is
 * the error thrown.
 */
export async function loadVo2Max(g: GarminClient, start: string, end: string, today: string): Promise<Vo2Load> {
	const cutoff = addDays(today, -SETTLED_AFTER_DAYS);
	const chunk = async ([cs, ce]: [string, string]): Promise<unknown[]> => {
		const name = `vo2max:v2:${cs}:${ce}`;
		const settled = ce <= cutoff;
		if (settled) {
			const hit = await g.getCached<unknown[]>(name);
			if (parseVo2Max(hit)) return hit!;
		}
		// cacheTtl 0: the client must not cache a reply we haven't checked.
		const raw = await g.get(VO2MAX_PATH(cs, ce), undefined, { cacheTtl: 0 });
		if (!parseVo2Max(raw)) throw new GarminApiError(`Garmin returned an unexpected VO2 max reply for ${cs}..${ce}.`);
		if (settled) await g.putCached(name, raw, CACHE_TTL_SECONDS);
		return raw as unknown[];
	};
	const chunks = vo2Chunks(start, end, today);
	if (!chunks.length) return { entries: [], readings: [], failed: [] };
	const results = await mapLimit(chunks, CONCURRENCY, async (c) => {
		try {
			return { ok: true as const, value: await chunk(c) };
		} catch (err) {
			return { ok: false as const, err, label: `${c[0]}..${c[1]}: ${err instanceof Error ? err.message : String(err)}` };
		}
	});
	const ok = results.flatMap((r) => (r.ok ? [r.value] : []));
	const failed = results.flatMap((r) => (r.ok ? [] : [r.label]));
	if (!ok.length) throw (results.find((r) => !r.ok) as { err: unknown }).err;
	const inRange = (d: unknown) => typeof d === "string" && d >= start && d <= end;
	const dateOf = (e: unknown) => (isObj(e) ? ((e.generic as Raw | null)?.calendarDate ?? (e.cycling as Raw | null)?.calendarDate) : undefined);
	const entries = ok.flat().filter((e) => inRange(dateOf(e)));
	return { entries, readings: parseVo2Max(entries) ?? [], failed };
}

/** The sport behind a reading, lower-cased; none for Garmin's INVALID label on older readings. */
const sourceOf = (r: Vo2Reading) => (r.sport && r.sport !== "INVALID" ? r.sport.toLowerCase() : undefined);

export const EMPTY_NOTES: Record<Vo2Series, string> = {
	generic:
		"No running/walking VO2 max in this range. Garmin calculates it from outdoor runs or walks with GPS and heart rate, " +
		"so this usually means none qualified, not missing data.",
	cycling:
		"No cycling VO2 max in this range. Garmin only calculates cycling VO2 max from rides with both heart rate and power " +
		"(a power meter or smart trainer), so this usually means no ride qualified, not missing data.",
};

/** The series' shape: every reading up to 31 days of range, weekly averages up to a year, monthly beyond. */
export function vo2Buckets(readings: Vo2Reading[], start: string, end: string): Raw[] {
	const days = daysBetween(start, end) + 1;
	if (days <= 31) return readings.map((r) => ({ date: r.date, value: r.value }));
	const [label, keyOf] = days <= 366 ? (["week", weekStart] as const) : (["month", (d: string) => d.slice(0, 7)] as const);
	const groups = new Map<string, number[]>();
	for (const r of readings) {
		const k = keyOf(r.date);
		groups.set(k, [...(groups.get(k) ?? []), r.value]);
	}
	return [...groups].map(([k, v]) => ({ [label]: k, avg: round(v.reduce((s, x) => s + x, 0) / v.length, 1), readings: v.length }));
}

/** get_fitness's compact view of one series (readings of that series only, oldest first). */
export function summarizeVo2Series(readings: Vo2Reading[], series: Vo2Series, start: string, end: string): Raw {
	if (!readings.length) return { readings: 0, note: EMPTY_NOTES[series] };
	const first = readings[0]!;
	const latest = readings.at(-1)!;
	let min = first;
	let max = first;
	for (const r of readings) {
		if (r.value < min.value) min = r;
		if (r.value > max.value) max = r;
	}
	return {
		latest: { value: latest.value, garmin_value: latest.garmin_value, date: latest.date, source: sourceOf(latest) },
		first: { value: first.value, date: first.date },
		change: round(latest.value - first.value, 1),
		min: { value: min.value, date: min.date },
		max: { value: max.value, date: max.date },
		readings: readings.length,
		series: vo2Buckets(readings, start, end),
	};
}

/** get_readiness's VO2 max: the latest running/walking reading, else the latest cycling one. */
export function latestVo2(readings: Vo2Reading[]): Raw | undefined {
	for (const series of VO2_SERIES) {
		const r = readings.filter((x) => x.series === series).at(-1);
		if (r) return { value: r.value, garmin_value: r.garmin_value, date: r.date, series };
	}
	return undefined;
}

/** Garmin's fitness age, compacted: ages, the components behind it, and which are stale. */
export function compactFitnessAge(raw: unknown): Raw | undefined {
	if (!isObj(raw)) return undefined;
	const c = isObj(raw.components) ? raw.components : {};
	const part = (k: string) => (isObj(c[k]) ? (c[k] as Raw) : undefined);
	const stale = ["rhr", "vigorousDaysAvg", "vigorousMinutesAvg", "bmi"].filter((k) => part(k)?.stale === true);
	const age = (v: unknown) => (num(v) === undefined ? undefined : round(num(v)!, 1));
	return {
		fitness_age: age(raw.fitnessAge),
		chronological_age: num(raw.chronologicalAge),
		previous_fitness_age: age(raw.previousFitnessAge),
		resting_hr: num(part("rhr")?.value),
		vigorous_days_per_week: num(part("vigorousDaysAvg")?.value),
		vigorous_minutes_per_week: num(part("vigorousMinutesAvg")?.value),
		weeks_averaged: num(part("vigorousDaysAvg")?.numOfWeeksForIm ?? part("vigorousMinutesAvg")?.numOfWeeksForIm),
		bmi: num(part("bmi")?.value),
		bmi_measured: typeof part("bmi")?.lastMeasurementDate === "string" ? part("bmi")!.lastMeasurementDate : undefined,
		stale: stale.length ? stale : undefined,
	};
}
