/**
 * How does the user's menstrual cycle relate to their sleep, HRV, resting HR,
 * stress, Body Battery and training? Groups each day by cycle phase and
 * compares phases with the user's own overall average.
 *
 * Cycle starts come from sampling Garmin's day view every 7 days: each
 * response's daySummary names the start date of the cycle that day falls in,
 * so a few dozen calls recover every cycle in a year without a day-by-day
 * scan. The endpoint's shape isn't confirmed against Garmin's spec, so
 * every field is optional and anything unrecognised is ignored rather than
 * failing the tool. Garmin's currentPhase integer is passed through in
 * detail='full' only: its encoding isn't documented, so phases are worked
 * out here from the cycle's own day numbers instead.
 *
 * Phases, by day of cycle:
 *   menstrual   1..periodLength (5 days when Garmin gives none)
 *   ovulatory   Garmin's fertile window (fertileWindowStart, lengthOfFertileWindow),
 *               else an estimate: (cycle length - 14) +/- 1
 *   follicular  between the two
 *   luteal      after the fertile window to the day before the next start
 * Luteal needs to know where the cycle ends, so it uses complete cycles, plus
 * the current one only when Garmin predicts its length.
 *
 * Patterns only: nothing here is a diagnosis, and the notes say so.
 */

import type { Unit } from "./analysis.ts";
import { addDays, daysBetween } from "./ranges.ts";
import { median, paceVsExpected, type RunPoint } from "./recovery.ts";
import { isObj, num, type Raw, round } from "./util.ts";
import type { DayRow } from "./wellness.ts";

export const FACTORS = ["hrv", "resting_hr", "sleep", "stress", "body_battery", "activities", "performance"] as const;
export type Factor = (typeof FACTORS)[number];
export const DEFAULT_FACTORS: Factor[] = FACTORS.filter((f) => f !== "performance");

export const PHASES = ["menstrual", "follicular", "ovulatory", "luteal"] as const;
export type Phase = (typeof PHASES)[number];

/** Days between day-view samples; shorter than any real cycle, so none is missed. */
export const SAMPLE_EVERY_DAYS = 7;
/**
 * Garmin data requests one call may make, day-view samples and wellness and
 * activity fetches together. Under Cloudflare's free-plan limit of 50
 * outbound requests per Worker call, with room for the token exchange and
 * profile settings (both usually cached). ToolOptions.cycleRequestBudget overrides it.
 */
export const CYCLE_REQUEST_BUDGET = 45;
/** Days per request for each source; the tool fetches with these, so the cost plan matches. */
export const REQUEST_CHUNK_DAYS = { daily: 365, sleep: 31, hrv: 92, activities: 92 } as const;
/** Day-view requests in flight at once. */
export const CYCLE_FETCH_CONCURRENCY = 5;
/** Cycles outside this range are flagged (not dropped). */
export const MIN_CYCLE_DAYS = 21;
export const MAX_CYCLE_DAYS = 45;
/** Start dates closer than this are one cycle whose start Garmin revised (e.g. a period logged late). */
const SAME_CYCLE_WITHIN_DAYS = 10;
const DEFAULT_PERIOD_DAYS = 5;
/** Confidence is "low" when any phase has fewer days (or runs) than this. */
export const MIN_PHASE_DAYS = 5;
/** Each phase needs this many days in a cycle before that cycle counts toward consistency. */
const MIN_DAYS_PER_CYCLE_PHASE = 2;

// ---- sampling and parsing ------------------------------------------------

/** Dates to sample across [start, end]: every 7 days, plus the last day. */
export function sampleDates(start: string, end: string): string[] {
	const out: string[] = [];
	for (let d = start; d <= end; d = addDays(d, SAMPLE_EVERY_DAYS)) out.push(d);
	if (out.at(-1) !== end) out.push(end);
	return out;
}

/** Whether the factors need the daily summaries (resting HR, stress, Body Battery, steps). */
export const needsDaily = (factors: Iterable<Factor>) =>
	[...factors].some((f) => f === "resting_hr" || f === "stress" || f === "body_battery" || f === "activities");

/**
 * Garmin data requests a call over [start, end] makes: one per sampled day,
 * then one per chunk of each source the factors need (one activity-list page
 * per chunk; more pages only from what the budget has left).
 */
export function requestCost(start: string, end: string, factors: readonly Factor[]): number {
	const days = daysBetween(start, end) + 1;
	const want = new Set(factors);
	const chunks = (size: number) => Math.ceil(days / size);
	let n = sampleDates(start, end).length;
	if (needsDaily(want)) n += chunks(REQUEST_CHUNK_DAYS.daily);
	if (want.has("sleep")) n += chunks(REQUEST_CHUNK_DAYS.sleep);
	if (want.has("hrv")) n += chunks(REQUEST_CHUNK_DAYS.hrv);
	if (want.has("activities")) n += chunks(REQUEST_CHUNK_DAYS.activities);
	if (want.has("performance")) n += chunks(REQUEST_CHUNK_DAYS.activities);
	return n;
}

/**
 * The earliest start, at or after `start`, whose call fits the budget: the
 * range is shortened from the oldest end, never the newest. Falls back to
 * `end` alone if even one day doesn't fit (the tool then still answers).
 */
export function fitToBudget(start: string, end: string, factors: readonly Factor[], budget: number): string {
	if (requestCost(start, end, factors) <= budget) return start;
	// Cost only falls as the start moves later, so binary-search the offset.
	let lo = 1;
	let hi = daysBetween(start, end);
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (requestCost(addDays(start, mid), end, factors) <= budget) hi = mid;
		else lo = mid + 1;
	}
	return addDays(start, hi);
}

/** The note for a range shortened to fit the request budget. */
export function budgetNote(start: string, end: string, cycles: number): string {
	return `Analysed ${start}–${end} (${cycles} cycle${cycles === 1 ? "" : "s"}) to stay within the request limit; ask for a shorter period for full coverage.`;
}

/** What one day view says about its cycle. Every field is optional. */
export interface CycleSample {
	date: string;
	startDate?: string;
	dayInCycle?: number;
	periodLength?: number;
	fertileWindowStart?: number;
	lengthOfFertileWindow?: number;
	predictedCycleLength?: number;
	cycleType?: string;
	/** Garmin's phase code, undocumented: passed through in detail='full' only. */
	currentPhase?: number;
	/** Logged symptoms, mood or flow, when Garmin returns any. */
	dayLog?: Raw;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (s: string) => {
	const t = Date.parse(`${s}T00:00:00Z`);
	return ISO_DATE.test(s) && !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};
const positiveInt = (v: unknown) => {
	const n = num(v);
	return n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined;
};

/**
 * Reads one day-view response ({daySummary, dayLog}). Returns undefined when
 * it holds nothing usable, so an unknown shape counts as "no data", not an error.
 */
export function parseDayView(date: string, payload: unknown): CycleSample | undefined {
	if (!isObj(payload)) return undefined;
	const log = isObj(payload.dayLog) && Object.keys(payload.dayLog).length ? payload.dayLog : undefined;
	const s = isObj(payload.daySummary) ? payload.daySummary : undefined;
	if (!s) return log ? { date, dayLog: log } : undefined;
	const dayInCycle = positiveInt(s.dayInCycle);
	let startDate = typeof s.startDate === "string" ? s.startDate.slice(0, 10) : undefined;
	if (startDate && (!realDate(startDate) || startDate > date)) startDate = undefined;
	if (!startDate && dayInCycle) startDate = addDays(date, -(dayInCycle - 1));
	const sample: CycleSample = {
		date,
		startDate,
		dayInCycle,
		periodLength: positiveInt(s.periodLength),
		fertileWindowStart: positiveInt(s.fertileWindowStart),
		lengthOfFertileWindow: positiveInt(s.lengthOfFertileWindow),
		predictedCycleLength: positiveInt(s.predictedCycleLength),
		cycleType: typeof s.cycleType === "string" ? s.cycleType : undefined,
		currentPhase: num(s.currentPhase),
		dayLog: log,
	};
	return sample.startDate || log ? sample : undefined;
}

// ---- cycles and phases ---------------------------------------------------

export interface Cycle {
	start: string;
	/** The next cycle's start, when known: the cycle is complete. */
	next_start?: string;
	/** Days from this start to the next. */
	length?: number;
	/** Garmin's predicted length; used only for the current, unfinished cycle. */
	predicted_length?: number;
	period_length?: number;
	fertile_start?: number;
	fertile_length?: number;
	cycle_type?: string;
	/** Garmin's raw phase codes seen on the sampled days (detail='full'). */
	phase_codes?: number[];
	flag?: string;
}

/**
 * Distinct cycles from the samples, oldest first. Starts under 10 days apart
 * are one cycle (Garmin revised the start), and the most recent sample's
 * start wins. Per-cycle fields come from the most recent sample that has them.
 */
export function buildCycles(samples: CycleSample[]): Cycle[] {
	// ASSUMPTION: daySummary.startDate in the day view for a past date is the
	// start of the cycle containing that date. Unverified against real data:
	// if Garmin instead always returns the current cycle's start, every sample
	// gives the same date and this finds only one cycle (the tool then reports
	// 0 complete cycles and low confidence rather than a wrong answer).
	const dated = samples.filter((s) => s.startDate).sort((a, b) => a.date.localeCompare(b.date));
	const byStart = [...new Set(dated.map((s) => s.startDate!))].sort();
	const groups: CycleSample[][] = [];
	let groupFirst: string | undefined;
	for (const start of byStart) {
		const members = dated.filter((s) => s.startDate === start);
		if (groupFirst !== undefined && daysBetween(groupFirst, start) < SAME_CYCLE_WITHIN_DAYS) {
			groups.at(-1)!.push(...members);
		} else {
			groups.push(members);
			groupFirst = start;
		}
	}
	const cycles: Cycle[] = groups.map((g) => {
		const latest = [...g].sort((a, b) => b.date.localeCompare(a.date));
		const pick = <K extends keyof CycleSample>(k: K) => latest.find((s) => s[k] !== undefined)?.[k];
		const codes = [...new Set(g.map((s) => s.currentPhase).filter((c): c is number => c !== undefined))];
		return {
			start: latest[0]!.startDate!,
			period_length: pick("periodLength") as number | undefined,
			fertile_start: pick("fertileWindowStart") as number | undefined,
			fertile_length: pick("lengthOfFertileWindow") as number | undefined,
			predicted_length: pick("predictedCycleLength") as number | undefined,
			cycle_type: pick("cycleType") as string | undefined,
			phase_codes: codes.length ? codes : undefined,
		};
	});
	for (let i = 0; i < cycles.length; i++) {
		const c = cycles[i]!;
		const next = cycles[i + 1];
		if (next) {
			c.next_start = next.start;
			c.length = daysBetween(c.start, next.start);
			// Garmin's prediction is for the current cycle only.
			c.predicted_length = undefined;
			if (c.length < MIN_CYCLE_DAYS) c.flag = `short cycle (${c.length} days, under ${MIN_CYCLE_DAYS})`;
			else if (c.length > MAX_CYCLE_DAYS) c.flag = `long cycle (${c.length} days, over ${MAX_CYCLE_DAYS})`;
		}
	}
	return cycles;
}

export interface PhaseDay {
	date: string;
	phase: Phase;
	cycle_start: string;
	day_in_cycle: number;
	/** In the current cycle, placed using Garmin's predicted length. */
	predicted?: boolean;
	/** True for a complete cycle (next start known). */
	complete: boolean;
}

export interface PhaseAssignment {
	days: PhaseDay[];
	/** Cycle starts whose ovulatory days were estimated (no fertile window from Garmin). */
	estimated_ovulation: string[];
	/** Cycle starts with no period length from Garmin (5 days assumed). */
	assumed_period_length: string[];
	/** The current cycle's start, when its days after the period were left out (no prediction). */
	current_left_out?: string;
}

/** Each day in [start, end] that falls in a known cycle, with its phase. */
export function assignPhases(cycles: Cycle[], start: string, end: string): PhaseAssignment {
	const out: PhaseAssignment = { days: [], estimated_ovulation: [], assumed_period_length: [] };
	for (const c of cycles) {
		const complete = c.next_start !== undefined;
		const length = complete ? c.length : c.predicted_length;
		const period = c.period_length ?? DEFAULT_PERIOD_DAYS;
		if (c.period_length === undefined) out.assumed_period_length.push(c.start);

		let fertileFrom: number | undefined;
		let fertileTo: number | undefined;
		if (c.fertile_start !== undefined) {
			fertileFrom = Math.max(c.fertile_start, period + 1);
			fertileTo = c.fertile_start + (c.fertile_length ?? 3) - 1;
		} else if (length !== undefined) {
			const ovulation = length - 14;
			fertileFrom = Math.max(ovulation - 1, period + 1);
			fertileTo = ovulation + 1;
			out.estimated_ovulation.push(c.start);
		}
		if (length !== undefined && fertileTo !== undefined) fertileTo = Math.min(fertileTo, length - 1);
		if (fertileFrom !== undefined && fertileTo !== undefined && fertileTo < fertileFrom) {
			fertileFrom = fertileTo = undefined; // too short a cycle to place one
		}

		// Without a known or predicted end, nothing past the fertile window (or the period) can be placed.
		const lastDay = length ?? fertileTo ?? period;
		if (length === undefined) out.current_left_out = c.start;
		for (let d = 1; d <= lastDay; d++) {
			const date = addDays(c.start, d - 1);
			if (date > end) break;
			if (date < start) continue;
			const phase: Phase | undefined =
				d <= period
					? "menstrual"
					: fertileFrom === undefined || fertileTo === undefined
						? undefined
						: d < fertileFrom
							? "follicular"
							: d <= fertileTo
								? "ovulatory"
								: "luteal";
			if (!phase) continue;
			out.days.push({
				date,
				phase,
				cycle_start: c.start,
				day_in_cycle: d,
				complete,
				predicted: complete ? undefined : true,
			});
		}
	}
	return out;
}

// ---- statistics ----------------------------------------------------------

export interface Point {
	value: number;
	phase: Phase;
	cycle_start: string;
	complete: boolean;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export interface PhaseStat {
	mean?: number;
	median?: number;
	n: number;
	vs_overall?: number;
	vs_overall_pct?: number;
}

/** Mean, median and count per phase, each against the overall mean of every phased value. */
export function phaseStats(points: Point[], dp = 1): { overall_mean?: number; by_phase: Record<Phase, PhaseStat> } {
	const overall = points.length ? mean(points.map((p) => p.value)) : undefined;
	const by_phase = {} as Record<Phase, PhaseStat>;
	for (const phase of PHASES) {
		const vals = points.filter((p) => p.phase === phase).map((p) => p.value);
		if (!vals.length || overall === undefined) {
			by_phase[phase] = { n: 0 };
			continue;
		}
		const m = mean(vals);
		by_phase[phase] = {
			mean: round(m, dp),
			median: round(median(vals), dp),
			n: vals.length,
			vs_overall: round(m - overall, dp),
			vs_overall_pct: overall !== 0 ? round(((m - overall) / Math.abs(overall)) * 100, 1) : undefined,
		};
	}
	return { overall_mean: overall === undefined ? undefined : round(overall, dp), by_phase };
}

export interface Consistency {
	cycles_compared: number;
	higher_in_luteal: number;
	lower_in_luteal: number;
	summary: string;
}

/**
 * In how many complete cycles the luteal mean was above or below the
 * follicular mean. A cycle counts only with 2+ values in each phase.
 */
export function consistency(points: Point[], about: string): Consistency {
	const cycles = new Map<string, { luteal: number[]; follicular: number[] }>();
	for (const p of points) {
		if (!p.complete || (p.phase !== "luteal" && p.phase !== "follicular")) continue;
		let c = cycles.get(p.cycle_start);
		if (!c) cycles.set(p.cycle_start, (c = { luteal: [], follicular: [] }));
		c[p.phase].push(p.value);
	}
	let higher = 0;
	let lower = 0;
	let compared = 0;
	for (const c of cycles.values()) {
		if (c.luteal.length < MIN_DAYS_PER_CYCLE_PHASE || c.follicular.length < MIN_DAYS_PER_CYCLE_PHASE) continue;
		compared++;
		const diff = mean(c.luteal) - mean(c.follicular);
		if (diff > 1e-9) higher++;
		else if (diff < -1e-9) lower++;
	}
	const summary =
		compared === 0
			? `No complete cycle had enough ${about} values in both the follicular and luteal phases to compare.`
			: higher === lower
				? `${cap(about)} showed no consistent direction: higher in luteal than follicular in ${higher} of ${compared} cycles, lower in ${lower}.`
				: `${cap(about)} was ${higher > lower ? "higher" : "lower"} in luteal than follicular in ${Math.max(higher, lower)} of ${compared} cycle${compared === 1 ? "" : "s"}.`;
	return { cycles_compared: compared, higher_in_luteal: higher, lower_in_luteal: lower, summary };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type Confidence = "low" | "moderate" | "good";

/** low: under 3 cycles compared, or a phase under 5 values; moderate: 3-5 cycles; good: 6+. */
export function confidenceFor(cyclesCompared: number, byPhase: Record<Phase, PhaseStat>): Confidence {
	const thinnest = Math.min(...PHASES.map((p) => byPhase[p].n));
	if (cyclesCompared < 3 || thinnest < MIN_PHASE_DAYS) return "low";
	return cyclesCompared <= 5 ? "moderate" : "good";
}

// ---- the analysis --------------------------------------------------------

interface MetricDef {
	factor: Factor;
	metric: string;
	about: string;
	dp: number;
	/** Daily value from the merged wellness row. */
	fromRow?: (r: DayRow) => unknown;
	/** Daily value from that day's activities (zero on a day without any). */
	fromActivities?: (acts: Raw[]) => number | undefined;
}

const minutes = (a: Raw) => (num(a.duration) ?? num(a.movingDuration) ?? 0) / 60;

const METRICS: MetricDef[] = [
	{ factor: "hrv", metric: "overnight_hrv_ms", about: "overnight HRV", dp: 1, fromRow: (r) => r.hrv?.lastNightAvg },
	{ factor: "resting_hr", metric: "resting_hr_bpm", about: "resting HR", dp: 1, fromRow: (r) => r.daily?.resting_hr },
	{ factor: "sleep", metric: "sleep_score", about: "sleep score", dp: 1, fromRow: (r) => r.sleep?.score },
	{ factor: "sleep", metric: "sleep_hours", about: "hours slept", dp: 2, fromRow: (r) => r.sleep?.sleep_h },
	{ factor: "stress", metric: "stress_avg", about: "average stress", dp: 1, fromRow: (r) => r.daily?.stress_avg },
	{
		factor: "body_battery",
		metric: "body_battery_peak",
		about: "Body Battery peak (usually on waking)",
		dp: 1,
		fromRow: (r) => r.daily?.body_battery_max,
	},
	{ factor: "activities", metric: "sessions_per_day", about: "activities per day", dp: 2, fromActivities: (a) => a.length },
	{
		factor: "activities",
		metric: "activity_minutes_per_day",
		about: "activity minutes per day",
		dp: 1,
		fromActivities: (a) => a.reduce((s, x) => s + minutes(x), 0),
	},
	{
		factor: "activities",
		metric: "training_load_per_day",
		about: "training load per day",
		dp: 1,
		fromActivities: (a) => a.reduce((s, x) => s + (num(x.activityTrainingLoad) ?? 0), 0),
	},
	{ factor: "activities", metric: "steps", about: "daily steps", dp: 0, fromRow: (r) => r.daily?.steps },
];

export interface CycleAnalysisInput {
	start: string;
	end: string;
	samples: CycleSample[];
	samplesChecked: number;
	factors: Factor[];
	rows: DayRow[];
	/** Every activity in the range, for the activities factor; undefined when not fetched or unavailable. */
	activities?: Raw[];
	/** Comparable runs (pairRuns) for the performance factor. */
	runs?: RunPoint[];
	activityType: string;
	unit: Unit;
	detail?: "compact" | "full";
	unavailable?: string[];
	/** The start the user asked for, when the range was shortened to fit the request budget. */
	requestedStart?: string;
	/** The activity list was cut short to stay within the request budget. */
	activitiesCapped?: boolean;
}

export const NO_CYCLE_DATA =
	"No menstrual cycle data found in this range. Cycle tracking has to be turned on in Garmin Connect (and periods logged there or on the watch) for this to work.";

/** The quick answer when sampling finds no cycle: no wellness data is fetched. */
export function noCycleResult(start: string, end: string, samplesChecked: number, unavailable: string[] = [], requestedStart?: string) {
	return {
		start_date: start,
		end_date: end,
		requested_start_date: requestedStart,
		cycles_analysed: 0,
		days_checked: samplesChecked,
		notes: requestedStart ? [budgetNote(start, end, 0), NO_CYCLE_DATA] : [NO_CYCLE_DATA],
		unavailable: unavailable.length ? unavailable : undefined,
	};
}

export function analyzeCycles(input: CycleAnalysisInput) {
	const { start, end } = input;
	const cycles = buildCycles(input.samples);
	if (!cycles.length) return noCycleResult(start, end, input.samplesChecked, input.unavailable, input.requestedStart);
	const assigned = assignPhases(cycles, start, end);
	const phaseOf = new Map(assigned.days.map((d) => [d.date, d]));
	const complete = cycles.filter((c) => c.next_start !== undefined);
	// Cycles analysed: complete ones with at least one day in the range.
	const inRange = complete.filter((c) => c.next_start! > start && c.start <= end);
	const lengths = inRange.map((c) => c.length!);
	const current = cycles.at(-1)!.next_start === undefined ? cycles.at(-1)! : undefined;
	const notes: string[] = [];
	const unavailable = [...(input.unavailable ?? [])];

	const rowByDate = new Map(input.rows.map((r) => [r.date, r]));
	const actsByDate = new Map<string, Raw[]>();
	for (const a of input.activities ?? []) {
		const d = String(a.startTimeLocal ?? "").slice(0, 10);
		const list = actsByDate.get(d);
		if (list) list.push(a);
		else actsByDate.set(d, [a]);
	}
	const toPoint = (date: string, value: unknown): Point | undefined => {
		const p = phaseOf.get(date);
		const v = num(value);
		return p && v !== undefined ? { value: v, phase: p.phase, cycle_start: p.cycle_start, complete: p.complete } : undefined;
	};

	const wanted = new Set(input.factors);
	const results: Raw[] = [];
	const perDay = new Map<string, Raw>();
	const describe = (def: { factor: Factor; metric: string; about: string; dp: number }, points: Point[], unitName: "n_days" | "n_runs") => {
		const { overall_mean, by_phase } = phaseStats(points, def.dp);
		const cons = consistency(points, def.about);
		const renamed = Object.fromEntries(
			PHASES.map((p) => {
				const { n, ...rest } = by_phase[p];
				return [p, { ...rest, [unitName]: n }];
			}),
		);
		results.push({
			factor: def.factor,
			metric: def.metric,
			about: def.about,
			overall_mean,
			by_phase: renamed,
			consistency: cons,
			confidence: confidenceFor(cons.cycles_compared, by_phase),
		});
	};

	for (const def of METRICS) {
		if (!wanted.has(def.factor)) continue;
		if (def.fromActivities && input.activities === undefined) continue;
		// Training load: skip when no activity carries one, rather than report a row of zeros.
		if (def.metric === "training_load_per_day" && !(input.activities ?? []).some((a) => num(a.activityTrainingLoad))) continue;
		const points: Point[] = [];
		for (const day of assigned.days) {
			const value = def.fromRow
				? (() => {
						const r = rowByDate.get(day.date);
						return r ? def.fromRow!(r) : undefined;
					})()
				: def.fromActivities!(actsByDate.get(day.date) ?? []);
			const p = toPoint(day.date, value);
			if (!p) continue;
			points.push(p);
			if (input.detail === "full") perDay.set(day.date, { ...perDay.get(day.date), [def.metric]: round(p.value, def.dp) });
		}
		if (!points.length) {
			results.push({ factor: def.factor, metric: def.metric, about: def.about, result: `No ${def.about} data on days with a known cycle phase.` });
			continue;
		}
		describe(def, points, "n_days");
	}
	if (wanted.has("activities") && input.activities === undefined) {
		notes.push("Activities couldn't be fetched, so the activities factor only has daily steps.");
	}

	if (wanted.has("performance")) {
		const runs = input.runs ?? [];
		const per = input.unit === "km" ? "km" : "mi";
		const def = {
			factor: "performance" as Factor,
			metric: `pace_vs_expected_s_per_${per}`,
			about: `pace at the same heart rate (s/${per} vs your own speed-for-HR line; + slower, - faster)`,
			dp: 0,
		};
		if (runs.length < 3) {
			results.push({ ...def, result: `Only ${runs.length} comparable ${input.activityType} activities in this range; not enough to compare phases.` });
		} else {
			const residual = paceVsExpected(runs, input.unit);
			const points = runs.map((r) => toPoint(r.date, residual(r))).filter((p): p is Point => p !== undefined);
			describe(def, points, "n_runs");
			notes.push(
				`Performance compares each ${input.activityType} activity with your own speed-for-heart-rate line (as analyze_recovery_impact does), so easy and hard sessions compare fairly. Races, sessions under 20 minutes and manual entries are left out; route and weather still vary.`,
			);
		}
	}

	// Notes, only where they apply; a shortened range first, since it changes what everything else covers.
	if (input.requestedStart) notes.unshift(budgetNote(start, end, inRange.length));
	if (input.activitiesCapped) {
		notes.push("The activity list was cut short to stay within the request limit, so some activities may be missing; ask for a shorter period for complete activity counts.");
	}
	if (inRange.length < 3) {
		notes.push(
			`Only ${inRange.length} complete cycle${inRange.length === 1 ? "" : "s"} in this range. Patterns need at least 3 cycles to mean much; try a longer period (up to a year).`,
		);
	}
	if (assigned.estimated_ovulation.length) {
		notes.push(
			`Garmin gave no fertile window for ${assigned.estimated_ovulation.length} cycle${assigned.estimated_ovulation.length === 1 ? "" : "s"}, so the ovulatory phase there is estimated as 14 days before the next period, +/- 1 day.`,
		);
	}
	if (cycles.some((c) => c.fertile_start !== undefined)) {
		notes.push("The ovulatory phase uses Garmin's fertile window, which Garmin predicts from cycle dates; it isn't a measured ovulation.");
	}
	if (assigned.assumed_period_length.length) {
		notes.push(`No period length from Garmin for ${assigned.assumed_period_length.length} cycle(s), so days 1-5 were treated as the menstrual phase.`);
	}
	const flagged = cycles.filter((c) => c.flag);
	if (flagged.length) {
		notes.push(
			`${flagged.length} cycle${flagged.length === 1 ? " is" : "s are"} outside ${MIN_CYCLE_DAYS}-${MAX_CYCLE_DAYS} days (flagged in cycles). They're kept in, but irregular cycles make phase averages less reliable. A missed or extra period log in Garmin Connect can also cause this.`,
		);
	}
	if (current) {
		notes.push(
			assigned.current_left_out === current.start
				? `The current cycle (started ${current.start}) has no predicted length from Garmin, so only its days up to ${current.fertile_start !== undefined ? "the fertile window" : "the end of the period"} are included.`
				: `The current cycle (started ${current.start}) is unfinished; its days are placed using Garmin's predicted length of ${current.predicted_length} days and don't count toward consistency.`,
		);
	}
	const logged = input.samples.filter((s) => s.dayLog);
	const symptoms = logged.length ? logSummary(logged, phaseOf) : undefined;
	notes.push(
		logged.length
			? "symptoms_and_mood counts what Garmin returned on the weekly sample days only, not every day."
			: "Garmin returned no logged symptoms, mood or flow on the sampled days, so those aren't included.",
	);
	notes.push(
		"A flat pattern is common and isn't a problem: hormonal contraception, for example, evens out the cycle's hormone swings. These are patterns in your own data, not a medical assessment.",
	);

	const phaseDays = Object.fromEntries(PHASES.map((p) => [p, assigned.days.filter((d) => d.phase === p).length]));
	const shownCycles = cycles
		.filter((c) => (c.next_start ?? addDays(end, 1)) > start)
		.map((c) => ({
			start: c.start,
			length: c.length,
			predicted_length: c.next_start === undefined ? c.predicted_length : undefined,
			current: c.next_start === undefined ? true : undefined,
			flag: c.flag,
			...(input.detail === "full"
				? {
						period_length: c.period_length,
						fertile_window: c.fertile_start === undefined ? undefined : { from_day: c.fertile_start, days: c.fertile_length },
						cycle_type: c.cycle_type,
						garmin_phase_codes: c.phase_codes,
					}
				: {}),
		}));

	const confidences = results.map((r) => r.confidence).filter((c): c is Confidence => typeof c === "string");
	return {
		start_date: start,
		end_date: end,
		requested_start_date: input.requestedStart,
		cycles_analysed: inRange.length,
		cycle_length: lengths.length
			? { mean: round(mean(lengths), 1), min: Math.min(...lengths), max: Math.max(...lengths) }
			: undefined,
		current_cycle: current
			? {
					start: current.start,
					day_in_cycle: daysBetween(current.start, end) + 1,
					predicted_length: current.predicted_length,
				}
			: undefined,
		phase_days: phaseDays,
		confidence: overallConfidence(inRange.length, confidences),
		results,
		symptoms_and_mood: symptoms,
		cycles: shownCycles,
		notes,
		unavailable: unavailable.length ? unavailable : undefined,
		...(input.detail === "full"
			? {
					days: assigned.days.map((d) => ({
						date: d.date,
						phase: d.phase,
						cycle_start: d.cycle_start,
						day_in_cycle: d.day_in_cycle,
						predicted: d.predicted,
						...perDay.get(d.date),
					})),
				}
			: {}),
	};
}

/** The weakest per-metric confidence, or the cycle count's alone when no metric had data. */
function overallConfidence(cyclesAnalysed: number, perMetric: Confidence[]): Confidence {
	const order: Confidence[] = ["low", "moderate", "good"];
	const byCycles: Confidence = cyclesAnalysed < 3 ? "low" : cyclesAnalysed <= 5 ? "moderate" : "good";
	return perMetric.reduce((lo, c) => (order.indexOf(c) < order.indexOf(lo) ? c : lo), byCycles);
}

/**
 * Counts what dayLog holds on the sampled days, by phase: string values and
 * named items in lists (e.g. "symptoms: CRAMPS"). The shape isn't documented,
 * so anything else is ignored.
 */
export function logSummary(samples: CycleSample[], phaseOf: Map<string, PhaseDay>) {
	const out: Record<string, { days_logged: number; items?: Record<string, number> }> = {};
	const label = (v: unknown): string | undefined => {
		if (typeof v === "string" && v) return v;
		if (isObj(v)) for (const k of ["name", "typeKey", "key", "type", "value"]) if (typeof v[k] === "string" && v[k]) return v[k] as string;
		return undefined;
	};
	for (const s of samples) {
		const phase = phaseOf.get(s.date)?.phase ?? "unknown_phase";
		const g = (out[phase] ??= { days_logged: 0 });
		g.days_logged++;
		for (const [k, v] of Object.entries(s.dayLog ?? {})) {
			if (/id$/i.test(k) || /date/i.test(k)) continue;
			const items = Array.isArray(v) ? v.map(label) : [label(v)];
			for (const item of items) {
				if (!item) continue;
				g.items ??= {};
				const key = `${k}: ${item}`;
				g.items[key] = (g.items[key] ?? 0) + 1;
			}
		}
	}
	return out;
}
