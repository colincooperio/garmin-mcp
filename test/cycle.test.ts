import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	analyzeCycles,
	assignPhases,
	buildCycles,
	confidenceFor,
	consistency,
	type CycleSample,
	CYCLE_REQUEST_BUDGET,
	DEFAULT_FACTORS,
	fitToBudget,
	NO_CYCLE_DATA,
	parseDayView,
	type Phase,
	phaseStats,
	type Point,
	requestCost,
	sampleDates,
} from "../src/cycle.ts";
import { addDays, daysBetween } from "../src/ranges.ts";
import type { DayRow } from "../src/wellness.ts";
import { callGarminTool } from "./tool-harness.ts";

// Synthetic fixtures. The day view's field names (daySummary.startDate,
// dayInCycle, periodLength, fertileWindowStart, lengthOfFertileWindow,
// predictedCycleLength, cycleType, currentPhase; dayLog) are the shape the
// tool expects; values here are made up.

type CalendarOpts = {
	periodLength?: number;
	fertile?: [number, number] | null;
	predicted?: number | null;
	dayLog?: (date: string) => unknown;
};

/** Cycle starts from a first start and successive lengths; the last start begins the current cycle. */
function starts(first: string, lengths: number[]): string[] {
	const out = [first];
	for (const l of lengths) out.push(addDays(out.at(-1)!, l));
	return out;
}

/** A day-view payload as Garmin would answer it on `date`, for a calendar of cycle starts. */
function dayView(date: string, cycleStarts: string[], o: CalendarOpts = {}): unknown {
	const start = [...cycleStarts].reverse().find((s) => s <= date);
	if (!start) return {};
	const fertile = o.fertile === undefined ? [12, 6] : o.fertile;
	return {
		daySummary: {
			startDate: start,
			dayInCycle: daysBetween(start, date) + 1,
			...(o.periodLength === 0 ? {} : { periodLength: o.periodLength ?? 5 }),
			...(fertile ? { fertileWindowStart: fertile[0], lengthOfFertileWindow: fertile[1] } : {}),
			...(o.predicted === null ? {} : { predictedCycleLength: o.predicted ?? 28 }),
			cycleType: "REGULAR",
			currentPhase: 2,
			educationContentMod: { anything: true },
		},
		dayLog: o.dayLog ? o.dayLog(date) : null,
	};
}

function samplesFor(s: string, e: string, cycleStarts: string[], o?: CalendarOpts): CycleSample[] {
	return sampleDates(s, e).flatMap((d) => {
		const x = parseDayView(d, dayView(d, cycleStarts, o));
		return x ? [x] : [];
	});
}

const phaseCount = (days: { phase: Phase }[], p: Phase) => days.filter((d) => d.phase === p).length;

describe("parseDayView", () => {
	it("reads the cycle fields and ignores the rest", () => {
		const s = parseDayView("2026-03-10", dayView("2026-03-10", ["2026-03-01"]))!;
		assert.equal(s.startDate, "2026-03-01");
		assert.equal(s.dayInCycle, 10);
		assert.equal(s.periodLength, 5);
		assert.equal(s.fertileWindowStart, 12);
		assert.equal(s.lengthOfFertileWindow, 6);
		assert.equal(s.predictedCycleLength, 28);
		assert.equal(s.cycleType, "REGULAR");
		assert.equal(s.currentPhase, 2);
		assert.equal(s.dayLog, undefined, "a null dayLog is no log");
	});

	it("derives the start from dayInCycle when startDate is missing or bad", () => {
		assert.equal(parseDayView("2026-03-10", { daySummary: { dayInCycle: 3 } })?.startDate, "2026-03-08");
		assert.equal(parseDayView("2026-03-10", { daySummary: { startDate: "2026-13-45", dayInCycle: 1 } })?.startDate, "2026-03-10");
		assert.equal(parseDayView("2026-03-10", { daySummary: { startDate: "2026-04-01" } }), undefined, "a start after the day isn't real");
	});

	it("treats unknown shapes as no data, never an error", () => {
		for (const v of [null, [], "x", 42, {}, { daySummary: null }, { daySummary: { foo: 1 } }, { daySummary: [] }]) {
			assert.equal(parseDayView("2026-03-10", v), undefined, JSON.stringify(v));
		}
		assert.equal(parseDayView("2026-03-10", { daySummary: { dayInCycle: "3", periodLength: -2 } }), undefined);
	});
});

describe("sampleDates", () => {
	it("samples every 7 days and always includes the last day", () => {
		const d = sampleDates("2026-01-01", "2026-01-20");
		assert.deepEqual(d, ["2026-01-01", "2026-01-08", "2026-01-15", "2026-01-20"]);
	});

	it("never spaces samples wider than 7 days, so no cycle is missed", () => {
		const d = sampleDates("2025-01-01", "2025-12-31");
		assert.equal(d.length, 53); // 364 days is exactly 52 steps, ending on the last day
		assert.ok(d.slice(1).every((x, i) => daysBetween(d[i]!, x) <= 7));
	});
});

describe("request budget", () => {
	it("counts samples plus one request per chunk of each source the factors need", () => {
		// 180 days: 27 samples (26 steps + the last day), daily 1, sleep 6, HRV 2, activities 2.
		assert.equal(requestCost("2026-06-03", "2026-11-29", DEFAULT_FACTORS), 27 + 1 + 6 + 2 + 2);
		assert.equal(requestCost("2026-06-03", "2026-11-29", ["hrv"]), 27 + 2);
		assert.equal(requestCost("2026-06-03", "2026-11-29", ["performance"]), 27 + 2);
		assert.ok(requestCost("2026-06-03", "2026-11-29", DEFAULT_FACTORS) <= CYCLE_REQUEST_BUDGET, "the default fits the default budget");
	});

	it("keeps a range that fits", () => {
		assert.equal(fitToBudget("2026-06-03", "2026-11-29", DEFAULT_FACTORS, CYCLE_REQUEST_BUDGET), "2026-06-03");
	});

	it("shortens a range that doesn't fit from the oldest end, as little as possible", () => {
		const end = "2026-11-29";
		const from = "2025-12-01";
		const start = fitToBudget(from, end, DEFAULT_FACTORS, CYCLE_REQUEST_BUDGET);
		assert.ok(start > from && start < end);
		assert.ok(requestCost(start, end, DEFAULT_FACTORS) <= CYCLE_REQUEST_BUDGET);
		assert.ok(requestCost(addDays(start, -1), end, DEFAULT_FACTORS) > CYCLE_REQUEST_BUDGET, "a day earlier would not fit");
	});

	it("falls back to the last day alone when even a short range won't fit", () => {
		assert.equal(fitToBudget("2026-01-01", "2026-11-29", DEFAULT_FACTORS, 1), "2026-11-29");
	});
});

describe("buildCycles and assignPhases", () => {
	const regular = starts("2026-01-05", [28, 28, 28, 28, 28, 28]);
	const end = addDays(regular.at(-1)!, 9); // day 10 of the current cycle

	it("rebuilds regular 28-day cycles from weekly samples", () => {
		const cycles = buildCycles(samplesFor(regular[0]!, end, regular));
		assert.deepEqual(cycles.map((c) => c.start), regular);
		assert.deepEqual(cycles.slice(0, -1).map((c) => c.length), [28, 28, 28, 28, 28, 28]);
		assert.ok(cycles.slice(0, -1).every((c) => c.predicted_length === undefined), "prediction only on the current cycle");
		assert.equal(cycles.at(-1)!.predicted_length, 28);
		assert.equal(cycles.at(-1)!.next_start, undefined);
	});

	it("places days 1-5 menstrual, the fertile window ovulatory, and the rest follicular or luteal", () => {
		const cycles = buildCycles(samplesFor(regular[0]!, end, regular));
		const { days, estimated_ovulation } = assignPhases(cycles.slice(0, 1), regular[0]!, end);
		assert.equal(phaseCount(days, "menstrual"), 5);
		assert.equal(phaseCount(days, "follicular"), 6); // days 6-11
		assert.equal(phaseCount(days, "ovulatory"), 6); // days 12-17
		assert.equal(phaseCount(days, "luteal"), 11); // days 18-28
		assert.deepEqual(estimated_ovulation, []);
		assert.equal(days.find((d) => d.day_in_cycle === 28)?.phase, "luteal");
	});

	it("merges a start Garmin revised a few days later into one cycle", () => {
		const samples: CycleSample[] = [
			{ date: "2026-01-10", startDate: "2026-01-05" },
			{ date: "2026-01-17", startDate: "2026-01-07" },
			{ date: "2026-02-10", startDate: "2026-02-04" },
		];
		const cycles = buildCycles(samples);
		assert.deepEqual(cycles.map((c) => c.start), ["2026-01-07", "2026-02-04"]);
		assert.equal(cycles[0]!.length, 28);
	});

	it("flags, but keeps, irregular cycles", () => {
		const irregular = starts("2026-01-05", [19, 33, 50, 27]);
		const cycles = buildCycles(samplesFor(irregular[0]!, addDays(irregular.at(-1)!, 3), irregular));
		assert.deepEqual(cycles.slice(0, -1).map((c) => c.length), [19, 33, 50, 27]);
		assert.match(cycles[0]!.flag!, /short cycle \(19 days/);
		assert.equal(cycles[1]!.flag, undefined);
		assert.match(cycles[2]!.flag!, /long cycle \(50 days/);
		const { days } = assignPhases(cycles, irregular[0]!, irregular.at(-1)!);
		assert.ok(days.some((d) => d.cycle_start === cycles[2]!.start && d.phase === "luteal"), "long cycle still analysed");
	});

	it("estimates the ovulatory days as next start - 14 +/- 1 without a fertile window", () => {
		const cycles = buildCycles(samplesFor(regular[0]!, end, regular, { fertile: null }));
		const { days, estimated_ovulation } = assignPhases(cycles.slice(0, 1), regular[0]!, end);
		assert.deepEqual(
			days.filter((d) => d.phase === "ovulatory").map((d) => d.day_in_cycle),
			[13, 14, 15],
		);
		assert.deepEqual(estimated_ovulation, [regular[0]]);
	});

	it("assumes days 1-5 when the period length isn't given", () => {
		const cycles = buildCycles(samplesFor(regular[0]!, end, regular, { periodLength: 0 }));
		const { days, assumed_period_length } = assignPhases(cycles.slice(0, 1), regular[0]!, end);
		assert.equal(phaseCount(days, "menstrual"), 5);
		assert.equal(assumed_period_length.length, 1);
	});

	it("places the current cycle with Garmin's prediction, marked predicted", () => {
		const late = addDays(regular.at(-1)!, 24); // day 25 of the current cycle
		const cycles = buildCycles(samplesFor(regular[0]!, late, regular));
		const { days, current_left_out } = assignPhases(cycles, regular[0]!, late);
		const current = days.filter((d) => d.cycle_start === regular.at(-1));
		assert.equal(current.length, 25);
		assert.ok(current.every((d) => d.predicted && !d.complete));
		assert.equal(current.at(-1)!.phase, "luteal");
		assert.equal(current_left_out, undefined);
	});

	it("leaves the current cycle's later days out when there's no prediction or fertile window", () => {
		const late = addDays(regular.at(-1)!, 24);
		const cycles = buildCycles(samplesFor(regular[0]!, late, regular, { predicted: null, fertile: null }));
		const { days, current_left_out } = assignPhases(cycles, regular[0]!, late);
		const current = days.filter((d) => d.cycle_start === regular.at(-1));
		assert.deepEqual([...new Set(current.map((d) => d.phase))], ["menstrual"]);
		assert.equal(current_left_out, regular.at(-1));
		// Complete cycles are unaffected: luteal still comes from the next start.
		assert.ok(days.some((d) => d.complete && d.phase === "luteal"));
	});

	it("skips days before the range and before the first known start", () => {
		const cycles = buildCycles(samplesFor(regular[0]!, end, regular));
		const from = addDays(regular[0]!, 10);
		const { days } = assignPhases(cycles, from, end);
		assert.ok(days.every((d) => d.date >= from && d.date <= end));
	});
});

describe("phase statistics", () => {
	const pt = (value: number, phase: Phase, cycle = "c1", complete = true): Point => ({ value, phase, cycle_start: cycle, complete });

	it("gives mean, median, count and the difference from the overall mean", () => {
		const points = [pt(40, "follicular"), pt(50, "follicular"), pt(30, "luteal"), pt(40, "luteal")];
		const { overall_mean, by_phase } = phaseStats(points);
		assert.equal(overall_mean, 40);
		assert.deepEqual(by_phase.follicular, { mean: 45, median: 45, n: 2, vs_overall: 5, vs_overall_pct: 12.5 });
		assert.deepEqual(by_phase.luteal, { mean: 35, median: 35, n: 2, vs_overall: -5, vs_overall_pct: -12.5 });
		assert.deepEqual(by_phase.menstrual, { n: 0 });
	});

	it("counts the cycles where luteal went the same way", () => {
		const points: Point[] = [];
		for (let c = 0; c < 6; c++) {
			const lower = c !== 3; // 5 of 6 lower
			for (let i = 0; i < 3; i++) {
				points.push(pt(50, "follicular", `c${c}`), pt(lower ? 45 : 55, "luteal", `c${c}`));
			}
		}
		// The current cycle (not complete) and a cycle with one luteal day don't count.
		points.push(pt(10, "follicular", "cur", false), pt(10, "follicular", "cur", false), pt(99, "luteal", "cur", false), pt(99, "luteal", "cur", false));
		points.push(pt(50, "follicular", "thin"), pt(50, "follicular", "thin"), pt(10, "luteal", "thin"));
		const c = consistency(points, "overnight HRV");
		assert.deepEqual(
			{ n: c.cycles_compared, lower: c.lower_in_luteal, higher: c.higher_in_luteal },
			{ n: 6, lower: 5, higher: 1 },
		);
		assert.equal(c.summary, "Overnight HRV was lower in luteal than follicular in 5 of 6 cycles.");
	});

	it("says when there's no consistent direction", () => {
		const points = [
			...[1, 2].flatMap(() => [pt(50, "follicular", "a"), pt(40, "luteal", "a")]),
			...[1, 2].flatMap(() => [pt(50, "follicular", "b"), pt(60, "luteal", "b")]),
		];
		assert.match(consistency(points, "resting HR").summary, /no consistent direction/);
	});

	it("sets confidence from cycles compared and the thinnest phase", () => {
		const full = { menstrual: { n: 20 }, follicular: { n: 20 }, ovulatory: { n: 20 }, luteal: { n: 20 } };
		assert.equal(confidenceFor(2, full), "low");
		assert.equal(confidenceFor(3, full), "moderate");
		assert.equal(confidenceFor(5, full), "moderate");
		assert.equal(confidenceFor(6, full), "good");
		assert.equal(confidenceFor(8, { ...full, ovulatory: { n: 4 } }), "low", "a phase under 5 days");
	});
});

describe("analyzeCycles", () => {
	const cycleStarts = starts("2026-01-05", [28, 29, 27, 28, 30, 28]);
	const end = addDays(cycleStarts.at(-1)!, 5);
	const start = cycleStarts[0]!;

	/** HRV 5 ms lower in luteal, resting HR flat, every day. */
	function rows(): DayRow[] {
		const out: DayRow[] = [];
		for (let d = start; d <= end; d = addDays(d, 1)) {
			const s = [...cycleStarts].reverse().find((x) => x <= d)!;
			const day = daysBetween(s, d) + 1;
			const luteal = day >= 18;
			out.push({ date: d, hrv: { lastNightAvg: luteal ? 45 : 50 }, daily: { resting_hr: 55, steps: 8000 } });
		}
		return out;
	}

	const base = () => ({
		start,
		end,
		samples: samplesFor(start, end, cycleStarts),
		samplesChecked: sampleDates(start, end).length,
		rows: rows(),
		activityType: "running",
		unit: "km" as const,
	});

	it("reports per-phase stats, a consistent HRV pattern and good confidence over 6 cycles", () => {
		const out = analyzeCycles({ ...base(), factors: ["hrv", "resting_hr"] }) as any;
		assert.equal(out.cycles_analysed, 6);
		assert.deepEqual(out.cycle_length, { mean: 28.3, min: 27, max: 30 });
		const hrv = out.results.find((r: any) => r.metric === "overnight_hrv_ms");
		assert.equal(hrv.by_phase.luteal.mean, 45);
		assert.equal(hrv.by_phase.follicular.mean, 50);
		assert.ok(hrv.by_phase.luteal.vs_overall < 0);
		assert.equal(hrv.consistency.lower_in_luteal, 6);
		assert.equal(hrv.consistency.summary, "Overnight HRV was lower in luteal than follicular in 6 of 6 cycles.");
		assert.equal(hrv.confidence, "good");
		const rhr = out.results.find((r: any) => r.metric === "resting_hr_bpm");
		assert.match(rhr.consistency.summary, /no consistent direction/);
		assert.equal(out.confidence, "good");
		assert.ok(out.notes.some((n: string) => /flat pattern is common/.test(n)));
		assert.ok(out.notes.some((n: string) => /no logged symptoms, mood or flow/.test(n)));
		assert.equal(out.days, undefined, "per-day table only with detail='full'");
		assert.ok(!JSON.stringify(out).includes("garmin_phase_codes"), "Garmin's phase codes only in full");
	});

	it("adds the per-day table and Garmin's raw phase codes with detail='full'", () => {
		const out = analyzeCycles({ ...base(), factors: ["hrv"], detail: "full" }) as any;
		assert.ok(out.days.length > 150);
		assert.ok(out.days[0].overnight_hrv_ms !== undefined);
		assert.deepEqual(out.cycles[0].garmin_phase_codes, [2]);
	});

	it("is low confidence with fewer than 3 cycles, and says so", () => {
		const short = cycleStarts.slice(0, 3);
		const e = addDays(short.at(-1)!, 3);
		const out = analyzeCycles({ ...base(), end: e, samples: samplesFor(start, e, short), factors: ["hrv"] }) as any;
		assert.equal(out.cycles_analysed, 2);
		assert.equal(out.confidence, "low");
		assert.ok(out.notes.some((n: string) => /Only 2 complete cycles/.test(n)));
	});

	it("counts activities per phase, zero on days without one", () => {
		const activities = [
			{ startTimeLocal: `${addDays(start, 7)} 07:00:00`, duration: 3600, activityTrainingLoad: 80 },
			{ startTimeLocal: `${addDays(start, 20)} 07:00:00`, duration: 1800, activityTrainingLoad: 40 },
		];
		const out = analyzeCycles({ ...base(), factors: ["activities"], activities }) as any;
		const sessions = out.results.find((r: any) => r.metric === "sessions_per_day");
		// Day 8 is follicular, day 21 luteal; the other phases had none.
		assert.ok(sessions.by_phase.follicular.mean > 0);
		assert.ok(sessions.by_phase.luteal.mean > 0);
		assert.equal(sessions.by_phase.menstrual.mean, 0);
		assert.equal(sessions.by_phase.ovulatory.mean, 0);
		assert.equal(sessions.by_phase.menstrual.n_days, 35, "7 cycles x 5 days: every menstrual day counts, with or without an activity");
		assert.ok(out.results.some((r: any) => r.metric === "training_load_per_day"));
		assert.ok(out.results.some((r: any) => r.metric === "steps"));
	});

	it("summarises logged symptoms by phase when dayLog has data", () => {
		const samples = samplesFor(start, end, cycleStarts, {
			dayLog: () => ({ symptoms: [{ name: "CRAMPS" }, "HEADACHE"], mood: "CALM", logId: 7 }),
		});
		const out = analyzeCycles({ ...base(), samples, factors: ["hrv"] }) as any;
		const all = Object.values(out.symptoms_and_mood) as any[];
		assert.equal(all.reduce((s, p) => s + p.days_logged, 0), samples.length);
		assert.ok(all.some((p) => p.items?.["symptoms: CRAMPS"] && p.items?.["mood: CALM"]));
		assert.ok(!JSON.stringify(out.symptoms_and_mood).includes("logId"));
		assert.ok(out.notes.some((n: string) => /weekly sample days only/.test(n)));
	});

	it("returns the no-data answer when no cycle is found", () => {
		const out = analyzeCycles({ ...base(), samples: [], factors: ["hrv"] }) as any;
		assert.equal(out.cycles_analysed, 0);
		assert.deepEqual(out.notes, [NO_CYCLE_DATA]);
	});
});

describe("analyze_cycle_impact tool", () => {
	const cycleStarts = starts("2026-01-05", [28, 28, 28, 28]);
	const s = "2026-01-05";
	const e = "2026-05-10";

	it("returns quickly without fetching wellness data when there's no cycle tracking", async () => {
		const paths: string[] = [];
		const out = await callGarminTool(
			"analyze_cycle_impact",
			(url) => {
				paths.push(url.pathname);
				// Some days 404, others an empty body: both mean "no data".
				return paths.length % 2 ? new Response("", { status: 404 }) : Response.json({ daySummary: null, dayLog: null });
			},
			{ start_date: s, end_date: e },
		);
		assert.equal(out.cycles_analysed, 0);
		assert.match(out.notes[0], /Cycle tracking has to be turned on in Garmin Connect/);
		assert.ok(paths.every((p) => p.startsWith("/periodichealth-service/menstrualcycle/dayview/")), "no wellness or activity fetches");
		assert.equal(paths.length, sampleDates(s, e).length);
	});

	it("samples the day view with at most 5 requests in flight and fetches only the factors asked for", async () => {
		const paths: string[] = [];
		let inFlight = 0;
		let peak = 0;
		const out = await callGarminTool(
			"analyze_cycle_impact",
			async (url) => {
				paths.push(url.pathname);
				const m = url.pathname.match(/dayview\/(\d{4}-\d{2}-\d{2})$/);
				if (m) {
					inFlight++;
					peak = Math.max(peak, inFlight);
					await new Promise((r) => setTimeout(r, 2));
					inFlight--;
					return Response.json(dayView(m[1]!, cycleStarts));
				}
				if (url.pathname.startsWith("/hrv-service/hrv/daily/")) {
					const [, , , , from, to] = url.pathname.split("/");
					const hrvSummaries = [];
					for (let d = from!; d <= to!; d = addDays(d, 1)) hrvSummaries.push({ calendarDate: d, lastNightAvg: 50 });
					return Response.json({ hrvSummaries });
				}
				return new Response("unexpected", { status: 500 });
			},
			{ start_date: s, end_date: e, factors: ["hrv"] },
		);
		assert.ok(peak <= 5, `peak in flight ${peak}`);
		assert.ok(!paths.some((p) => p.includes("sleep") || p.includes("dailysummaries") || p.includes("activities")));
		assert.equal(out.cycles_analysed, 4);
		assert.equal(out.results[0].metric, "overnight_hrv_ms");
		assert.equal(out.unavailable, undefined);
	});

	/**
	 * A fake Garmin for a year of regular cycles: answers every endpoint the
	 * tool uses, and records each request path in order.
	 */
	function yearOfGarmin(opts: { fullActivityPages?: boolean } = {}) {
		const yearStarts = starts("2025-11-03", Array(14).fill(28));
		const paths: string[] = [];
		const fetch = (url: URL) => {
			paths.push(url.pathname);
			const p = url.pathname;
			const dv = p.match(/dayview\/(\d{4}-\d{2}-\d{2})$/);
			if (dv) return Response.json(dayView(dv[1]!, yearStarts));
			if (p.startsWith("/hrv-service/")) return Response.json({ hrvSummaries: [] });
			if (p.startsWith("/sleep-service/")) return Response.json([]);
			if (p.startsWith("/usersummary-service/")) return Response.json({ data: [] });
			if (p.startsWith("/activitylist-service/")) {
				const n = opts.fullActivityPages ? 100 : 3;
				const day = url.searchParams.get("startDate")!;
				return Response.json(Array.from({ length: n }, (_, i) => ({ activityId: i, startTimeLocal: `${day} 07:00:00`, duration: 1800 })));
			}
			return new Response("unexpected", { status: 500 });
		};
		return { paths, fetch };
	}

	it("shortens a long range to fit the request budget, says so, and fetches samples before factors", async () => {
		const g = yearOfGarmin();
		const out = await callGarminTool("analyze_cycle_impact", g.fetch, { start_date: "2025-12-01", end_date: "2026-11-29" });
		assert.ok(g.paths.length <= CYCLE_REQUEST_BUDGET, `${g.paths.length} requests`);
		assert.equal(out.requested_start_date, "2025-12-01");
		assert.ok(out.start_date > "2025-12-01");
		assert.equal(out.end_date, "2026-11-29", "the newest end is kept");
		assert.equal(out.notes[0], `Analysed ${out.start_date}–2026-11-29 (${out.cycles_analysed} cycles) to stay within the request limit; ask for a shorter period for full coverage.`);
		assert.ok(out.cycles_analysed >= 6);
		const lastSample = g.paths.findLastIndex((p) => p.includes("/dayview/"));
		const firstOther = g.paths.findIndex((p) => !p.includes("/dayview/"));
		assert.ok(lastSample < firstOther, "every day-view sample before any wellness or activity fetch");
		assert.ok(g.paths.filter((p) => p.includes("/dayview/")).every((p) => p.slice(-10) >= out.start_date));
		assert.equal(out.unavailable, undefined, "nothing failed partway");
	});

	it("honours a configured budget", async () => {
		const g = yearOfGarmin();
		const out = await callGarminTool(
			"analyze_cycle_impact",
			g.fetch,
			{ start_date: "2026-03-01", end_date: "2026-11-29", factors: ["hrv"] },
			{ cycleRequestBudget: 20 },
		);
		assert.ok(g.paths.length <= 20, `${g.paths.length} requests`);
		assert.equal(out.requested_start_date, "2026-03-01");
		assert.match(out.notes[0], /to stay within the request limit/);
	});

	it("leaves a range that fits alone, with no budget note", async () => {
		const g = yearOfGarmin();
		const out = await callGarminTool("analyze_cycle_impact", g.fetch, { start_date: "2026-06-03", end_date: "2026-11-29" });
		assert.equal(out.start_date, "2026-06-03");
		assert.equal(out.requested_start_date, undefined);
		assert.ok(!out.notes.some((n: string) => /request limit/.test(n)));
	});

	it("stops paging activities when the budget runs out, and notes it", async () => {
		const g = yearOfGarmin({ fullActivityPages: true });
		const out = await callGarminTool("analyze_cycle_impact", g.fetch, { start_date: "2026-06-03", end_date: "2026-11-29", factors: ["activities"] });
		assert.ok(g.paths.length <= CYCLE_REQUEST_BUDGET, `${g.paths.length} requests`);
		assert.ok(out.notes.some((n: string) => /activity list was cut short/.test(n)));
		assert.ok(out.results.some((r: any) => r.metric === "sessions_per_day"));
	});

	it("includes the budget note on the no-data answer too", async () => {
		const paths: string[] = [];
		const out = await callGarminTool(
			"analyze_cycle_impact",
			(url) => (paths.push(url.pathname), Response.json({})),
			{ start_date: "2026-01-01", end_date: "2026-11-29", factors: ["hrv"] },
			{ cycleRequestBudget: 10 },
		);
		assert.ok(paths.length <= 10);
		assert.equal(out.cycles_analysed, 0);
		assert.match(out.notes[0], /\(0 cycles\) to stay within the request limit/);
		assert.match(out.notes[1], /Cycle tracking has to be turned on/);
	});

	it("rejects ranges over a year", async () => {
		await assert.rejects(
			callGarminTool("analyze_cycle_impact", () => Response.json({}), { start_date: "2024-01-01", end_date: "2025-12-31" }),
			/max is 366/,
		);
	});
});
