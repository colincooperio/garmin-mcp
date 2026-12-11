import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { _resetCachesForTests, GarminClient } from "../src/garmin.ts";
import { MemoryKV } from "../src/memory-kv.ts";
import { addDays, daysBetween } from "../src/ranges.ts";
import {
	compactFitnessAge,
	EMPTY_NOTES,
	latestVo2,
	loadVo2Max,
	parseVo2Max,
	summarizeVo2Series,
	vo2Chunks,
	vo2Buckets,
} from "../src/vo2max.ts";
import { callGarminTool } from "./tool-harness.ts";

const fixture = (name: string): Record<string, unknown>[] =>
	JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
const ALL = fixture("vo2max-all.json"); // 2026-09-13..2026-12-11, running only, cycling always null
const WITH_CYCLING = fixture("vo2max-with-cycling.json"); // 2022-12-09..2023-12-09, INVALID generic + Zwift cycling
const CYCLING_ONLY = fixture("vo2max-cycling.json"); // []

const VO2_PATH = /^\/metrics-service\/metrics\/maxmet\/daily\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/;
const FITNESS_AGE = /^\/fitnessage-service\/fitnessage\/v2\/\d{4}-\d{2}-\d{2}$/;
/** Synthetic fitness age reply, in Garmin's shape. */
const AGE = {
	chronologicalAge: 41,
	fitnessAge: 33.456,
	previousFitnessAge: 34.04,
	components: {
		vigorousDaysAvg: { value: 3.1, stale: false, numOfWeeksForIm: 6 },
		rhr: { value: 48, stale: false },
		vigorousMinutesAvg: { value: 150.5, stale: false, numOfWeeksForIm: 6 },
		bmi: { value: 22.9, stale: true, lastMeasurementDate: "2026-02-03" },
	},
	lastUpdated: "2026-12-11T00:00:00.0",
};

const dateOf = (e: Record<string, unknown>) =>
	((e.generic ?? e.cycling) as { calendarDate: string }).calendarDate;
/** Answers a VO2 max request with the fixture's entries in the requested range, as Garmin would. */
const vo2Reply = (entries: Record<string, unknown>[], url: URL) => {
	const [, s, e] = VO2_PATH.exec(url.pathname)!;
	return Response.json(entries.filter((x) => dateOf(x) >= s! && dateOf(x) <= e!));
};

/** A fake Garmin for tool calls: VO2 max from `entries`, fitness age, empty everything else. Records every URL. */
function garmin(entries: Record<string, unknown>[], seen: URL[], overrides: { vo2?: number; age?: number } = {}) {
	return (url: URL) => {
		seen.push(url);
		if (VO2_PATH.test(url.pathname)) return overrides.vo2 ? new Response("{}", { status: overrides.vo2 }) : vo2Reply(entries, url);
		if (FITNESS_AGE.test(url.pathname)) return overrides.age ? new Response("{}", { status: overrides.age }) : Response.json(AGE);
		return Response.json([]);
	};
}

const readings = (entries: unknown) => parseVo2Max(entries)!;

describe("parseVo2Max", () => {
	it("reads both parts, one reading per part, by date", () => {
		const all = readings(ALL);
		assert.equal(all.length, 30);
		assert.ok(all.every((r) => r.series === "generic" && r.sport === "RUNNING" && r.subSport === "GENERIC"));
		assert.deepEqual(all[0], { series: "generic", date: "2026-09-13", value: 51.2, garmin_value: 51, sport: "RUNNING", subSport: "GENERIC" });

		const mixed = readings(WITH_CYCLING);
		assert.equal(mixed.filter((r) => r.series === "generic").length, 211);
		assert.equal(mixed.filter((r) => r.series === "cycling").length, 21);
		const both = mixed.filter((r) => r.date === "2023-01-08");
		assert.deepEqual(both.map((r) => [r.series, r.value]), [["cycling", 41], ["generic", 39.6]], "a day with both parts");
		assert.ok(mixed.some((r) => r.date === "2023-01-13" && r.series === "cycling"), "generic null, cycling only");
		assert.deepEqual(readings(CYCLING_ONLY), []);
	});

	it("keeps Garmin's INVALID labels on older readings, with their values", () => {
		const old = readings(WITH_CYCLING).filter((r) => r.series === "generic");
		assert.ok(old.every((r) => r.sport === "INVALID" && r.subSport === "INVALID"));
		assert.deepEqual(old[0], { series: "generic", date: "2022-12-09", value: 39.1, garmin_value: 39, sport: "INVALID", subSport: "INVALID" });
	});

	it("keeps the precise and the Garmin value exactly as sent, never deriving one from the other", () => {
		for (const [fx, list] of [[ALL, readings(ALL)], [WITH_CYCLING, readings(WITH_CYCLING)]] as const) {
			for (const r of list) {
				const raw = fx.find((e) => (e[r.series] as { calendarDate?: string } | null)?.calendarDate === r.date)![r.series] as Record<string, number>;
				assert.equal(r.value, raw.vo2MaxPreciseValue);
				assert.equal(r.garmin_value, raw.vo2MaxValue);
			}
		}
		// The same precise value, rounded differently by Garmin: both kept.
		const half = readings(ALL).filter((r) => r.value === 49.5);
		assert.deepEqual(half.map((r) => [r.date, r.garmin_value]), [["2026-10-13", 49], ["2026-11-18", 50]]);
	});

	it("rejects anything that isn't Garmin's list", () => {
		for (const raw of [null, {}, "x", [1], [null], [{ generic: { calendarDate: "2026-01-01" } }], [{ generic: { calendarDate: "soon", vo2MaxPreciseValue: 50 } }], [{ cycling: "x" }]]) {
			assert.equal(parseVo2Max(raw), undefined, JSON.stringify(raw));
		}
	});
});

describe("VO2 max summaries", () => {
	const all = readings(ALL);

	it("reports latest, first, change, min and max with dates, and the source sport", () => {
		const s = summarizeVo2Series(all, "generic", "2026-09-12", "2026-12-11");
		assert.deepEqual(s.latest, { value: 50.1, garmin_value: 50, date: "2026-12-11", source: "running" });
		assert.deepEqual(s.first, { value: 51.2, date: "2026-09-13" });
		assert.equal(s.change, -1.1);
		assert.deepEqual(s.min, { value: 48.5, date: "2026-11-01" });
		assert.deepEqual(s.max, { value: 51.2, date: "2026-09-13" });
		assert.equal(s.readings, 30);
	});

	it("omits the source for Garmin's INVALID label, and says cycling is cycling", () => {
		const mixed = readings(WITH_CYCLING);
		const generic = summarizeVo2Series(mixed.filter((r) => r.series === "generic"), "generic", "2022-12-09", "2023-12-09");
		assert.deepEqual(generic.latest, { value: 42.2, garmin_value: 42, date: "2023-12-09", source: undefined });
		const cycling = summarizeVo2Series(mixed.filter((r) => r.series === "cycling"), "cycling", "2022-12-09", "2023-12-09");
		assert.deepEqual(cycling.latest, { value: 42, garmin_value: 42, date: "2023-03-10", source: "cycling" });
	});

	it("buckets the series: every reading up to 31 days, weekly up to a year, monthly beyond", () => {
		const last31 = all.filter((r) => r.date >= "2026-11-11");
		assert.deepEqual(vo2Buckets(last31, "2026-11-11", "2026-12-11"), last31.map((r) => ({ date: r.date, value: r.value })));

		const weekly = vo2Buckets(all, "2026-09-12", "2026-12-11");
		assert.ok(weekly.every((b) => new Date(`${b.week}T00:00:00Z`).getUTCDay() === 1), "weeks start Monday");
		assert.equal(weekly.reduce((n, b) => n + (b.readings as number), 0), 30);
		assert.deepEqual(weekly.at(-1), { week: "2026-12-07", avg: 50.2, readings: 2 }, "50.2 and 50.1");
		assert.ok(weekly.every((b) => !("date" in b) && !("month" in b)));

		const monthly = vo2Buckets(all, "2025-11-07", "2026-12-11");
		assert.deepEqual(monthly.map((b) => [b.month, b.readings]), [["2026-09", 6], ["2026-10", 9], ["2026-11", 12], ["2026-12", 3]]);
		// 366 days is still weekly; 367 goes monthly.
		assert.ok("week" in vo2Buckets(all, "2025-12-11", "2026-12-11")[0]!);
		assert.ok("month" in vo2Buckets(all, "2025-12-10", "2026-12-11")[0]!);
	});

	it("explains an empty series instead of returning nothing", () => {
		assert.deepEqual(summarizeVo2Series([], "cycling", "2026-01-01", "2026-12-31"), { readings: 0, note: EMPTY_NOTES.cycling });
		assert.match(EMPTY_NOTES.cycling, /both heart rate and power \(a power meter or smart trainer\)/);
		assert.match(EMPTY_NOTES.generic, /outdoor runs or walks with GPS and heart rate/);
	});

	it("latestVo2 prefers running/walking, then cycling", () => {
		const mixed = readings(WITH_CYCLING);
		assert.deepEqual(latestVo2(mixed), { value: 42.2, garmin_value: 42, date: "2023-12-09", series: "generic" });
		assert.deepEqual(latestVo2(mixed.filter((r) => r.series === "cycling")), { value: 42, garmin_value: 42, date: "2023-03-10", series: "cycling" });
		assert.equal(latestVo2([]), undefined);
	});

	it("compacts fitness age", () => {
		assert.deepEqual(compactFitnessAge(AGE), {
			fitness_age: 33.5,
			chronological_age: 41,
			previous_fitness_age: 34,
			resting_hr: 48,
			vigorous_days_per_week: 3.1,
			vigorous_minutes_per_week: 150.5,
			weeks_averaged: 6,
			bmi: 22.9,
			bmi_measured: "2026-02-03",
			stale: ["bmi"],
		});
		assert.equal(compactFitnessAge(null), undefined);
	});
});

describe("loadVo2Max", () => {
	const client = (kv: MemoryKV, reply: (url: URL) => Response, hits: URL[]) => {
		_resetCachesForTests();
		const jwt = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86_400 })).toString("base64url")}.s`;
		return new GarminClient({
			apiKey: "k",
			kv,
			cacheResponses: true,
			fetch: async (input) => {
				const url = new URL(String(input));
				if (url.pathname.endsWith("/token")) return new Response(jwt);
				hits.push(url);
				return reply(url);
			},
		});
	};
	const spans = (hits: URL[]) => hits.map((u) => VO2_PATH.exec(u.pathname)!.slice(1, 3) as [string, string]).sort();

	it("asks for whole calendar years (at most 366 days), the current one up to today", () => {
		assert.deepEqual(vo2Chunks("2023-12-20", "2024-01-10", "2026-12-11"), [
			["2023-01-01", "2023-12-31"],
			["2024-01-01", "2024-12-31"],
		]);
		assert.equal(daysBetween("2024-01-01", "2024-12-31") + 1, 366, "a leap year is 366 days, which Garmin accepts");
		assert.deepEqual(vo2Chunks("2025-12-12", "2026-12-11", "2026-12-11"), [
			["2025-01-01", "2025-12-31"],
			["2026-01-01", "2026-12-11"],
		]);
		assert.deepEqual(vo2Chunks("2026-03-01", "2027-02-01", "2026-12-11"), [["2026-01-01", "2026-12-11"]], "nothing after today");
		assert.deepEqual(vo2Chunks("2027-01-01", "2027-02-01", "2026-12-11"), []);
	});

	it("fetches each year the range touches and trims to the range, without a sport filter", async () => {
		const hits: URL[] = [];
		const out = await loadVo2Max(client(new MemoryKV(), (u) => vo2Reply(WITH_CYCLING, u), hits), "2022-12-20", "2023-01-10", "2026-12-11");
		assert.deepEqual(spans(hits), [
			["2022-01-01", "2022-12-31"],
			["2023-01-01", "2023-12-31"],
		]);
		assert.ok(hits.every((u) => u.search === ""), "no query string, so no sport filter");
		assert.ok(out.readings.length > 0);
		assert.ok(out.readings.every((r) => r.date >= "2022-12-20" && r.date <= "2023-01-10"));
		assert.ok(out.entries.every((e) => dateOf(e as Record<string, unknown>) >= "2022-12-20" && dateOf(e as Record<string, unknown>) <= "2023-01-10"));
		assert.deepEqual(out.failed, []);
	});

	it("splits a 3-year range into one request per calendar year", async () => {
		const hits: URL[] = [];
		const out = await loadVo2Max(client(new MemoryKV(), (u) => vo2Reply(WITH_CYCLING, u), hits), "2021-12-10", "2024-12-08", "2026-12-11");
		assert.deepEqual(spans(hits).map(([s]) => s), ["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01"]);
		for (const [s, e] of spans(hits)) assert.ok(daysBetween(s, e) + 1 <= 366);
		assert.equal(out.readings.length, readings(WITH_CYCLING).length, "the fixture's year falls inside the range");
	});

	it("last_365_days on consecutive days re-fetches only the current year", async () => {
		const kv = new MemoryKV();
		const hits: URL[] = [];
		await loadVo2Max(client(kv, (u) => vo2Reply(ALL, u), hits), "2025-12-12", "2026-12-11", "2026-12-11");
		assert.deepEqual(spans(hits), [["2025-01-01", "2025-12-31"], ["2026-01-01", "2026-12-11"]]);
		const next: URL[] = [];
		const out = await loadVo2Max(client(kv, (u) => vo2Reply(ALL, u), next), "2025-12-13", "2026-12-12", "2026-12-12");
		assert.deepEqual(spans(next), [["2026-01-01", "2026-12-12"]], "2025 came from the cache");
		assert.equal(out.readings.length, 30);
	});

	it("caches settled years once they parse, and never a malformed reply", async () => {
		const kv = new MemoryKV();
		const hits: URL[] = [];
		const range = ["2023-02-01", "2023-06-30"] as const; // in 2023, a settled year
		await assert.rejects(loadVo2Max(client(kv, () => Response.json({ unexpected: true }), hits), ...range, "2026-12-11"), /unexpected VO2 max reply/);
		await assert.rejects(loadVo2Max(client(kv, () => new Response("<html>"), hits), ...range, "2026-12-11"));
		assert.equal(hits.length, 2);
		const good = await loadVo2Max(client(kv, (u) => vo2Reply(WITH_CYCLING, u), hits), ...range, "2026-12-11");
		assert.equal(hits.length, 3, "the malformed replies weren't cached");
		const again = await loadVo2Max(client(kv, () => assert.fail("expected the cached year"), hits), ...range, "2026-12-11");
		assert.deepEqual(again.readings, good.readings);
		// Another range in the same year is the same request, so the same cache entry.
		await loadVo2Max(client(kv, () => assert.fail("expected the cached year"), hits), "2023-11-01", "2023-12-09", "2026-12-11");
	});

	it("doesn't cache the current year, nor last year until 3 days into the new one", async () => {
		const kv = new MemoryKV();
		const hits: URL[] = [];
		for (let i = 0; i < 2; i++) await loadVo2Max(client(kv, (u) => vo2Reply(ALL, u), hits), "2026-12-01", "2026-12-09", "2026-12-11");
		assert.equal(hits.length, 2);
		const early: URL[] = [];
		for (let i = 0; i < 2; i++) await loadVo2Max(client(kv, (u) => vo2Reply(ALL, u), early), "2026-12-20", "2026-12-31", "2027-01-02");
		assert.equal(early.length, 2, "2026 isn't settled on 2 January");
		const settled: URL[] = [];
		for (let i = 0; i < 2; i++) await loadVo2Max(client(kv, (u) => vo2Reply(ALL, u), settled), "2026-12-20", "2026-12-31", "2027-01-03");
		assert.equal(settled.length, 1, "settled from 3 January");
	});

	it("returns the chunks that worked and lists the one that failed", async () => {
		const hits: URL[] = [];
		const out = await loadVo2Max(
			client(new MemoryKV(), (u) => (u.pathname.includes("/2022-01-01/") ? new Response("{}", { status: 500 }) : vo2Reply(WITH_CYCLING, u)), hits),
			"2021-12-10",
			"2024-12-08",
			"2026-12-11",
		);
		assert.equal(out.failed.length, 1);
		assert.match(out.failed[0]!, /^2022-01-01\.\.2022-12-31: /);
		assert.ok(out.readings.length > 0);
		assert.ok(out.readings.every((r) => !r.date.startsWith("2022")));
	});
});

describe("get_fitness", () => {
	it("returns both series, the empty-cycling note and fitness age, never sending a sport filter", async () => {
		const seen: URL[] = [];
		const out = await callGarminTool("get_fitness", garmin(ALL, seen), { start_date: "2026-09-12", end_date: "2026-12-11" });
		assert.equal(out.generic.readings, 30);
		assert.deepEqual(out.generic.latest, { value: 50.1, garmin_value: 50, date: "2026-12-11", source: "running" });
		assert.ok(out.generic.series.every((b: Record<string, unknown>) => "week" in b));
		assert.deepEqual(out.cycling, { readings: 0, note: EMPTY_NOTES.cycling });
		assert.equal(out.fitness_age.fitness_age, 33.5);
		assert.ok(seen.some((u) => u.pathname === "/fitnessage-service/fitnessage/v2/2026-12-11"), "fitness age as of the end date");
		assert.ok(seen.every((u) => !u.searchParams.has("sport")));
		assert.equal(out.unavailable, undefined);
	});

	it("sport 'cycling' returns only the cycling series; an empty reply ([]) gets the note", async () => {
		const out = await callGarminTool("get_fitness", garmin(CYCLING_ONLY, []), { start_date: "2026-09-12", end_date: "2026-12-11", sport: "cycling" });
		assert.equal(out.generic, undefined);
		assert.deepEqual(out.cycling, { readings: 0, note: EMPTY_NOTES.cycling });
	});

	it("sport 'running' is the generic series, and its own empty note", async () => {
		const out = await callGarminTool("get_fitness", garmin(CYCLING_ONLY, []), { start_date: "2026-09-12", end_date: "2026-12-11", sport: "running" });
		assert.equal(out.cycling, undefined);
		assert.deepEqual(out.generic, { readings: 0, note: EMPTY_NOTES.generic });
	});

	it("spans years a calendar year per request, monthly, with cycling from rides with power", async () => {
		const seen: URL[] = [];
		const out = await callGarminTool("get_fitness", garmin(WITH_CYCLING, seen), { start_date: "2021-12-10", end_date: "2024-12-08" });
		assert.equal(seen.filter((u) => VO2_PATH.test(u.pathname)).length, 4, "2021 to 2024");
		assert.equal(out.cycling.readings, 21);
		assert.equal(out.cycling.latest.source, "cycling");
		assert.ok(out.generic.series.every((b: Record<string, unknown>) => "month" in b));
		assert.equal(out.generic.latest.source, undefined, "INVALID isn't shown as a source");
	});

	it("defaults to the last 365 days and accepts up to 10 years", async () => {
		const seen: URL[] = [];
		const out = await callGarminTool("get_fitness", garmin([], seen), {});
		assert.equal(daysBetween(out.start_date, out.end_date), 364);
		const ten = await callGarminTool("get_fitness", garmin([], []), { start_date: addDays("2026-12-11", -3652), end_date: "2026-12-11" });
		assert.equal(ten.end_date, "2026-12-11");
	});

	it("returns what it can when one source fails", async () => {
		const noAge = await callGarminTool("get_fitness", garmin(ALL, [], { age: 500 }), { start_date: "2026-09-12", end_date: "2026-12-11" });
		assert.equal(noAge.generic.readings, 30);
		assert.equal(noAge.fitness_age, undefined);
		assert.match(noAge.unavailable[0], /^fitness age: .*HTTP 500/);
		const noVo2 = await callGarminTool("get_fitness", garmin(ALL, [], { vo2: 500 }), { start_date: "2026-09-12", end_date: "2026-12-11" });
		assert.equal(noVo2.generic, undefined, "no empty-series note when the fetch failed");
		assert.equal(noVo2.fitness_age.chronological_age, 41);
		assert.match(noVo2.unavailable[0], /^vo2max: .*HTTP 500/);
	});

	it("detail 'full' returns Garmin's entries in range and the raw fitness age", async () => {
		const out = await callGarminTool("get_fitness", garmin(ALL, []), { start_date: "2026-12-01", end_date: "2026-12-11", detail: "full" });
		// Compare dates and values: the output strips Garmin's null parts.
		assert.deepEqual(
			out.vo2max.map((e: Record<string, unknown>) => e.generic),
			ALL.filter((e) => dateOf(e) >= "2026-12-01").map((e) => e.generic),
		);
		assert.equal(out.fitness_age.fitnessAge, AGE.fitnessAge);
	});

	it("detail 'full' with one sport returns that part of each entry, dropping entries without it", async () => {
		const range = { start_date: "2023-01-01", end_date: "2023-03-31", detail: "full" };
		const inRange = WITH_CYCLING.filter((e) => dateOf(e) >= "2023-01-01" && dateOf(e) <= "2023-03-31");
		const cycling = await callGarminTool("get_fitness", garmin(WITH_CYCLING, []), { ...range, sport: "cycling" });
		assert.deepEqual(cycling.vo2max, inRange.filter((e) => e.cycling).map((e) => e.cycling));
		const running = await callGarminTool("get_fitness", garmin(WITH_CYCLING, []), { ...range, sport: "running" });
		assert.deepEqual(running.vo2max, inRange.filter((e) => e.generic).map((e) => e.generic));
		assert.ok(running.vo2max.length < inRange.length, "the cycling-only days are dropped");
		const all = await callGarminTool("get_fitness", garmin(WITH_CYCLING, []), range);
		assert.equal(all.vo2max.length, inRange.length);
		assert.ok(all.vo2max.some((e: Record<string, unknown>) => e.generic && e.cycling), "whole entries");
	});
});

describe("VO2 max in get_readiness and summarize_wellness", () => {
	it("get_readiness adds the latest reading from the last 30 days, without a sport filter", async () => {
		const seen: URL[] = [];
		const out = await callGarminTool("get_readiness", garmin(ALL, seen), { date: "2026-12-11" });
		assert.deepEqual(out.vo2max, { value: 50.1, garmin_value: 50, date: "2026-12-11", series: "generic" });
		const vo2 = seen.filter((u) => VO2_PATH.test(u.pathname));
		assert.equal(vo2.length, 1);
		assert.match(vo2[0]!.pathname, /\/daily\/2026-01-01\/\d{4}-\d{2}-\d{2}$/, "the whole year, trimmed to the 30 days");
		assert.ok(seen.every((u) => !u.searchParams.has("sport")));
	});

	it("get_readiness falls back to cycling, and leaves VO2 max out quietly when there's none or the call fails", async () => {
		const cyclingOnly = WITH_CYCLING.filter((e) => e.cycling).map((e) => ({ ...e, generic: null }));
		const cyc = await callGarminTool("get_readiness", garmin(cyclingOnly, []), { date: "2023-03-20" });
		assert.deepEqual(cyc.vo2max, { value: 42, garmin_value: 42, date: "2023-03-10", series: "cycling" });

		const none = await callGarminTool("get_readiness", garmin(ALL, []), { date: "2026-06-01" });
		assert.equal(none.vo2max, undefined);
		for (const status of [500, 400]) {
			const failed = await callGarminTool("get_readiness", garmin(ALL, [], { vo2: status }), { date: "2026-12-11" });
			assert.equal(failed.vo2max, undefined);
			assert.ok(!(failed.unavailable ?? []).some((u: string) => /vo2/i.test(u)), "fails soft, not reported");
		}
	});

	it("summarize_wellness adds VO2 max per period only when asked, omitting series without readings", async () => {
		const seen: URL[] = [];
		const out = await callGarminTool("summarize_wellness", garmin(ALL, seen), {
			start_date: "2026-09-13",
			end_date: "2026-12-11",
			include: ["vo2max"],
		});
		assert.deepEqual(
			out.groups.map((g: { period: string; vo2max: unknown }) => [g.period, g.vo2max]),
			[
				["2026-09", { generic: { avg: 50.8, readings: 6 } }],
				["2026-10", { generic: { avg: 49.1, readings: 9 } }],
				["2026-11", { generic: { avg: 49.4, readings: 12 } }],
				["2026-12", { generic: { avg: 50.2, readings: 3 } }],
			],
		);
		assert.ok(seen.every((u) => !u.searchParams.has("sport")));
		assert.ok(out.groups.every((g: Record<string, unknown>) => !("days" in g)), "vo2max alone: no days count");

		const withSleep = await callGarminTool(
			"summarize_wellness",
			(url) =>
				url.pathname === "/sleep-service/sleep/dailySleepSummariesByDate"
					? Response.json([{ calendarDate: "2026-12-01", sleepTimeSeconds: 28_800 }])
					: garmin(ALL, [])(url),
			{ start_date: "2026-12-01", end_date: "2026-12-11", include: ["sleep", "vo2max"], group_by: "total" },
		);
		assert.equal(withSleep.groups[0].days, 1, "days counts sleep days only, not VO2 max readings");
		assert.equal(withSleep.groups[0].vo2max.generic.readings, 3);

		const byDefault: URL[] = [];
		await callGarminTool("summarize_wellness", garmin(ALL, byDefault), { start_date: "2026-09-13", end_date: "2026-12-11" });
		assert.ok(!byDefault.some((u) => VO2_PATH.test(u.pathname)), "not in the default include");
	});

	it("summarize_wellness reports both series when there are rides with power, and keeps its 366-day limit", async () => {
		const out = await callGarminTool("summarize_wellness", garmin(WITH_CYCLING, []), {
			start_date: "2023-01-01",
			end_date: "2023-03-31",
			include: ["vo2max"],
			group_by: "total",
		});
		const g = out.groups[0].vo2max;
		assert.ok(g.generic.readings > 0 && g.cycling.readings > 0);
		await assert.rejects(
			callGarminTool("summarize_wellness", garmin(ALL, []), { start_date: "2025-01-01", end_date: "2026-01-02", include: ["vo2max"] }),
			/max is 366/,
		);
	});
});

describe("server instructions", () => {
	it("route VO2 max to get_fitness and no longer say it's unavailable", async () => {
		const { InMemoryTransport } = await import("@modelcontextprotocol/server");
		const { createGarminServer } = await import("../src/server.ts");
		const server = createGarminServer(() => assert.fail("no client needed"));
		const [c, s] = InMemoryTransport.createLinkedPair();
		const got = new Promise<any>((resolve) => (c.onmessage = resolve as any));
		await server.connect(s);
		await c.start();
		await c.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
		const text: string = (await got).result.instructions;
		await server.close();
		assert.match(text, /VO2 max \('is my VO2 max going up', cycling VO2 max\), fitness level or fitness age -> get_fitness/);
		assert.match(text, /SpO2, VO2 max \(running\/walking and cycling\) and fitness age/);
		assert.doesNotMatch(text, /VO2 max history/);
	});
});
