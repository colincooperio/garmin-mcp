// Proof that consolidating the wellness tools lost nothing. For every tool
// removed in 2.0.0, the call that replaces it must make exactly the Garmin
// requests the old tool made (same paths, same params, same per-endpoint
// chunking) and return the same shape, built by the same compact / local-time
// functions the old tool used. New calls may add requests on purpose (get_weight
// now fetches the goal too); those are listed as `added`.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	compactActivityDetail,
	compactBodyBattery,
	compactDailySummary,
	compactHeartRate,
	compactSleep,
	compactSpo2,
	dailySummaryRows,
	stripNoise,
	stripPersonal,
} from "../src/compact.ts";
import { localizeTimes } from "../src/times.ts";
import { callGarminTool } from "./tool-harness.ts";

const S = "2026-01-01";
const E = "2026-01-10";
const D = "2026-01-05";
const TZ = "UTC"; // the harness's profile time zone
const SETTINGS = "/userprofile-service/userprofile/settings";

// Garmin replies, realistic enough for the compact functions to have work to do.
const SLEEP_NIGHT = {
	calendarDate: D,
	sleepTimeSeconds: 28320,
	deepSleepSeconds: 5400,
	remSleepSeconds: 6000,
	lightSleepSeconds: 16920,
	awakeSleepSeconds: 600,
	sleepStartTimestampGMT: 1767566470000,
	sleepEndTimestampGMT: 1767594790000,
	sleepStartTimestampLocal: 1767566470000,
	sleepEndTimestampLocal: 1767594790000,
	sleepScores: { overall: { value: 81, qualifierKey: "GOOD" } },
};
const DAILY_REPLY = { data: [{ calendarDate: D, movement: { steps: { value: 9876, goal: 8000 } }, heartRate: { restingValue: 50 } }] };
const HRV_RANGE = { hrvSummaries: [{ calendarDate: D, lastNightAvg: 45, weeklyAvg: 47, status: "BALANCED", createTimeStamp: "2026-01-05T06:00:00.0" }] };
const BODY_BATTERY = [{ date: D, chargedValue: 60, drainedValue: 55, bodyBatteryValuesArray: [[1767571200000, 80]] }];
const STRESS = [{ calendarDate: D, values: { overallStressLevel: 30, highStressDuration: 600 } }];
const STEPS = [{ calendarDate: D, totalSteps: 9876, totalDistance: 7000, stepGoal: 8000 }];
const HYDRATION = [{ calendarDate: D, value: { valueInML: 1500, goalInML: 2500 } }];
const WELLNESS_ACTS = [{ summaryId: "x", startTimeGMT: "2026-01-05T08:00:00.0", activityType: "WALKING", durationInSeconds: 900 }];
const HRV_NIGHT = { hrvSummary: { calendarDate: D, lastNightAvg: 45 }, hrvReadings: [{ hrvValue: 44, readingTimeGMT: "2026-01-05T02:00:00.0" }] };
const HEART_RATE = {
	calendarDate: D,
	restingHeartRate: 50,
	maxHeartRate: 150,
	minHeartRate: 45,
	startTimestampGMT: "2026-01-05T00:00:00.0",
	heartRateValues: [
		[1767571200000, 60],
		[1767574800000, 70],
		[1767603600000, 120],
	],
};
const SPO2 = { calendarDate: D, averageSpO2: 96, lowestSpO2: 91, spO2HourlyAverages: [[1767571200000, 95]] };
const NUTRITION = { dailyNutritionGoals: { calories: 2200 }, mealDetails: [{ mealName: "breakfast", calories: 450 }] };
const CYCLE_SUMMARY = { cycleDay: 9, phase: "FOLLICULAR" };
const CYCLE_DAYVIEW = { dayLogs: [{ symptom: "CRAMPS", loggedTimeGMT: "2026-01-05T09:00:00.0" }] };
const WEIGHT = { dailyWeightSummaries: [{ summaryDate: D, latestWeight: { weight: 74000, date: 1767600000000, timestampGMT: 1767600000000 } }] };
const WEIGHT_GOAL = { goalType: "WEIGHT", goalValue: 72000, startDate: S, goalRange: { min: 71000, max: 73000 } };
// A detail='full' activity with every personal field seen in real replies
// (values made up), nested where Garmin puts them.
const ACTIVITY_FULL = {
	activityId: 11,
	activityUUID: { uuid: "00000000-0000-0000-0000-000000000000" },
	activityName: "Morning Run",
	userProfileId: 123456,
	activityTypeDTO: { typeId: 1, typeKey: "running", parentTypeId: 17 },
	eventTypeDTO: { typeKey: "uncategorized" },
	locationName: "Somewhere",
	metadataDTO: {
		manufacturer: "GARMIN",
		userInfoDto: {
			userProfilePk: 123456,
			displayname: "abc-display-id",
			fullname: "Test Person",
			profileImageUrlLarge: "https://example.com/l.png",
			profileImageUrlMedium: "https://example.com/m.png",
			profileImageUrlSmall: "https://example.com/s.png",
			userPro: false,
		},
		sensors: [{ manufacturer: "GARMIN", serialNumber: 3999999999, sku: "006-B0000-00", fitProductNumber: 4000, sourceType: "LOCAL", antplusDeviceType: "HEART_RATE", softwareVersion: 2.1, batteryStatus: "OK" }],
	},
	summaryDTO: { startTimeLocal: "2026-01-05T07:00:00.0", distance: 10000, duration: 3000, averageSpeed: 3.333, averageHR: 150, unitOfPoolLength: { unitId: 1, unitKey: "meter" } },
};
const ACTIVITY_12 = { ...ACTIVITY_FULL, activityId: 12, activityName: "Evening Run" };
const SEARCH_FULL = [
	{
		activityId: 11,
		activityName: "Morning Run",
		activityType: { typeId: 1, typeKey: "running" },
		ownerId: 123456,
		ownerDisplayName: "abc-display-id",
		ownerFullName: "Test Person",
		ownerProfileImageUrlSmall: "https://example.com/s.png",
		ownerProfileImageUrlMedium: "https://example.com/m.png",
		ownerProfileImageUrlLarge: "https://example.com/l.png",
		manufacturer: "GARMIN",
		distance: 10000,
	},
];
const WORKOUT = [{ workoutName: "6x800", sportType: { sportTypeKey: "running" }, steps: [{ intensity: "INTERVAL", durationType: "DISTANCE", durationValue: 800, targetType: "SPEED", targetValueLow: 4.1, targetValueHigh: 4.3 }], createdDate: "2026-01-04T20:00:00.0" }];
const FITNESS_AGE = { chronologicalAge: 41, fitnessAge: 33.4, previousFitnessAge: 34, components: { rhr: { value: 48, stale: false } }, lastUpdated: "2026-01-05T00:00:00.0" };

/** What the tool output looks like after formatResult (noise stripped, JSON round trip). */
const asServed = (v: unknown) => JSON.parse(JSON.stringify(stripNoise(v) ?? null));
const local = (v: unknown) => localizeTimes(v, undefined, TZ);
const q = (path: string, params: Record<string, string> = {}) => {
	const sp = new URLSearchParams(params).toString();
	return sp ? `${path}?${sp}` : path;
};

type Case = {
	old: string;
	oldArgs: object;
	tool: string;
	args: object;
	/** Requests the old tool made: path plus query, in any order. */
	requests: string[];
	/** Requests the new call adds on purpose (a pattern where the date depends on today). */
	added?: (string | RegExp)[];
	/** Garmin's reply per request path (prefix match); anything else gets []. */
	replies: Record<string, unknown>;
	/** The old tool's output for those replies, built the way it built it. */
	oldOutput: unknown;
	/** Where the old output sits in the new tool's output. */
	pick: (out: any) => unknown;
};

const RANGE = { start_date: S, end_date: E };
const DAY = { date: D };

const CASES: Case[] = [
	{
		old: "get_daily_summaries",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["daily"] },
		requests: [q("/usersummary-service/v2/dailysummaries", { startDate: S, endDate: E })],
		replies: { "/usersummary-service/v2/dailysummaries": DAILY_REPLY },
		oldOutput: dailySummaryRows(DAILY_REPLY).map(compactDailySummary),
		pick: (o) => o.daily,
	},
	{
		old: "get_sleep_summaries",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["sleep"] },
		requests: [q("/sleep-service/sleep/dailySleepSummariesByDate", { startDate: S, endDate: E })],
		replies: { "/sleep-service/sleep/dailySleepSummariesByDate": [SLEEP_NIGHT] },
		oldOutput: [compactSleep(SLEEP_NIGHT, TZ)],
		pick: (o) => o.sleep,
	},
	{
		old: "get_hrv_summaries",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["hrv"] },
		requests: [`/hrv-service/hrv/daily/${S}/${E}`],
		replies: { "/hrv-service/hrv/daily/": HRV_RANGE },
		oldOutput: local(HRV_RANGE),
		pick: (o) => o.hrv,
	},
	{
		old: "get_body_battery",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["body_battery"] },
		requests: [q("/wellness-service/wellness/bodyBattery/reports/daily", { startDate: S, endDate: E })],
		replies: { "/wellness-service/wellness/bodyBattery/reports/daily": BODY_BATTERY },
		oldOutput: BODY_BATTERY.map((r) => compactBodyBattery(r, TZ)),
		pick: (o) => o.body_battery,
	},
	{
		old: "get_stress",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["stress"] },
		requests: [`/usersummary-service/stats/stress/daily/${S}/${E}`],
		replies: { "/usersummary-service/stats/stress/daily/": STRESS },
		oldOutput: local(STRESS),
		pick: (o) => o.stress,
	},
	{
		old: "get_steps",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["steps"] },
		requests: [`/usersummary-service/stats/steps/daily/${S}/${E}`],
		replies: { "/usersummary-service/stats/steps/daily/": STEPS },
		oldOutput: local(STEPS),
		pick: (o) => o.steps,
	},
	{
		old: "get_hydration",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["hydration"] },
		requests: [`/usersummary-service/stats/hydration/daily/${S}/${E}`],
		replies: { "/usersummary-service/stats/hydration/daily/": HYDRATION },
		oldOutput: local(HYDRATION),
		pick: (o) => o.hydration,
	},
	{
		old: "get_wellness_activity_summaries",
		oldArgs: RANGE,
		tool: "get_wellness_days",
		args: { ...RANGE, metrics: ["wellness_activities"] },
		requests: [`/wellnessactivity-service/activity/summary/range/${S}/${E}`],
		replies: { "/wellnessactivity-service/activity/summary/range/": WELLNESS_ACTS },
		oldOutput: local(WELLNESS_ACTS),
		pick: (o) => o.wellness_activities,
	},
	{
		old: "get_sleep",
		oldArgs: DAY,
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "sleep" },
		requests: [q("/sleep-service/sleep/dailySleep", { date: D })],
		replies: { "/sleep-service/sleep/dailySleep": SLEEP_NIGHT },
		oldOutput: compactSleep(SLEEP_NIGHT, TZ),
		pick: (o) => o,
	},
	{
		old: "get_hrv",
		oldArgs: DAY,
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "hrv" },
		requests: [`/hrv-service/hrv/${D}`],
		replies: { "/hrv-service/hrv/": HRV_NIGHT },
		oldOutput: local(HRV_NIGHT),
		pick: (o) => o,
	},
	{
		old: "get_heart_rate",
		oldArgs: { ...DAY, from: "01:00", to: "09:00" },
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "heart_rate", from: "01:00", to: "09:00" },
		requests: [q("/wellness-service/wellness/dailyHeartRate", { date: D })],
		replies: { "/wellness-service/wellness/dailyHeartRate": HEART_RATE },
		oldOutput: compactHeartRate(HEART_RATE, { from: "01:00", to: "09:00" }, TZ),
		pick: (o) => o,
	},
	{
		old: "get_spo2",
		oldArgs: DAY,
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "spo2" },
		requests: [`/wellness-service/wellness/daily/spo2acclimation/${D}`],
		replies: { "/wellness-service/wellness/daily/spo2acclimation/": SPO2 },
		oldOutput: compactSpo2(SPO2, TZ),
		pick: (o) => o,
	},
	{
		old: "get_nutrition",
		oldArgs: DAY,
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "nutrition" },
		requests: [q(`/nutrition-service/food/logs/${D}`, { includeMedia: "false" })],
		replies: { "/nutrition-service/food/logs/": NUTRITION },
		oldOutput: local(NUTRITION),
		pick: (o) => o,
	},
	{
		old: "get_menstrual_cycle",
		oldArgs: DAY,
		tool: "get_wellness_detail",
		args: { ...DAY, metric: "menstrual_cycle" },
		requests: [`/periodichealth-service/menstrualcycle/summary/${D}`, q(`/periodichealth-service/menstrualcycle/dayview/${D}`, { reducedResponse: "true" })],
		replies: { "/periodichealth-service/menstrualcycle/summary/": CYCLE_SUMMARY, "/periodichealth-service/menstrualcycle/dayview/": CYCLE_DAYVIEW },
		oldOutput: local({ summary: CYCLE_SUMMARY, dayView: CYCLE_DAYVIEW }),
		pick: (o) => o,
	},
	{
		old: "get_weight (measurements)",
		oldArgs: RANGE,
		tool: "get_weight",
		args: RANGE,
		requests: [q(`/weight-service/weight/range/${S}/${E}`, { includeAll: "true" })],
		added: [`/goal-service/goal/user/effective/weightgoal/${S}/${E}`],
		replies: { "/weight-service/weight/range/": WEIGHT, "/goal-service/": WEIGHT_GOAL },
		oldOutput: local(WEIGHT),
		pick: (o) => o.measurements,
	},
	{
		old: "get_weight_goals",
		oldArgs: RANGE,
		tool: "get_weight",
		args: RANGE,
		requests: [`/goal-service/goal/user/effective/weightgoal/${S}/${E}`],
		added: [q(`/weight-service/weight/range/${S}/${E}`, { includeAll: "true" })],
		replies: { "/weight-service/weight/range/": WEIGHT, "/goal-service/": WEIGHT_GOAL },
		oldOutput: local(WEIGHT_GOAL),
		pick: (o) => o.goal,
	},
	{
		old: "get_fitness_age",
		oldArgs: DAY,
		tool: "get_fitness",
		args: { start_date: D, end_date: D, detail: "full" },
		requests: [`/fitnessage-service/fitnessage/v2/${D}`],
		// VO2 max for the range: the whole of 2026 up to today, trimmed afterwards.
		added: [/^\/metrics-service\/metrics\/maxmet\/daily\/2026-01-01\/\d{4}-\d{2}-\d{2}$/],
		replies: { "/fitnessage-service/": FITNESS_AGE, "/metrics-service/": [] },
		oldOutput: local(FITNESS_AGE),
		pick: (o) => o.fitness_age,
	},
	{
		old: "get_activity (one ID)",
		oldArgs: { activity_id: "11" },
		tool: "get_activity",
		args: { activity_ids: ["11"] },
		requests: ["/activity-service/activity/11"],
		replies: { "/activity-service/activity/11": ACTIVITY_FULL },
		oldOutput: compactActivityDetail(ACTIVITY_FULL),
		pick: (o) => o,
	},
	{
		old: "get_activity (full)",
		oldArgs: { activity_id: "11", detail: "full" },
		tool: "get_activity",
		args: { activity_ids: ["11"], detail: "full" },
		requests: ["/activity-service/activity/11"],
		replies: { "/activity-service/activity/11": ACTIVITY_FULL },
		// Apart from the personal fields, now stripped.
		oldOutput: stripPersonal(ACTIVITY_FULL),
		pick: (o) => o,
	},
	{
		old: "compare_activities",
		oldArgs: { activity_ids: ["11", "12", "404"] },
		tool: "get_activity",
		args: { activity_ids: ["11", "12", "404"] },
		requests: ["/activity-service/activity/11", "/activity-service/activity/12", "/activity-service/activity/404"],
		replies: { "/activity-service/activity/11": ACTIVITY_FULL, "/activity-service/activity/12": ACTIVITY_12 },
		oldOutput: { activities: [compactActivityDetail(ACTIVITY_FULL), compactActivityDetail(ACTIVITY_12)] },
		// The missing one is listed in unavailable, as before (its message is checked below).
		pick: (o) => ({ activities: o.activities }),
	},
	{
		old: "get_activity_workouts",
		oldArgs: { activity_id: "11" },
		tool: "get_activity",
		args: { activity_ids: ["11"], include_workout: true },
		requests: ["/activity-service/activity/11/workouts"],
		added: ["/activity-service/activity/11"],
		replies: { "/activity-service/activity/11/workouts": WORKOUT, "/activity-service/activity/11": ACTIVITY_FULL },
		oldOutput: local(WORKOUT),
		pick: (o) => o.workout,
	},
];

/** Calls the new tool against a fake Garmin; returns its output and the requests it made (path + query). */
async function call(c: Pick<Case, "tool" | "args" | "replies">) {
	const seen: string[] = [];
	const out = await callGarminTool(
		c.tool,
		(url) => {
			seen.push(url.pathname + url.search);
			// Longest matching prefix, so /activity/11/workouts isn't answered as /activity/11.
			const hit = Object.entries(c.replies)
				.filter(([prefix]) => url.pathname.startsWith(prefix))
				.sort(([a], [b]) => b.length - a.length)[0];
			if (!hit && url.pathname.startsWith("/activity-service/")) return new Response("not found", { status: 404 });
			return Response.json(hit ? hit[1] : []);
		},
		c.args,
	);
	return { out, seen: seen.filter((s) => !s.startsWith(SETTINGS)) };
}

describe("every removed tool has an exact equivalent", () => {
	for (const c of CASES) {
		it(`${c.old}(${JSON.stringify(c.oldArgs)}) -> ${c.tool}(${JSON.stringify(c.args)})`, async () => {
			const { out, seen } = await call(c);
			const added = c.added ?? [];
			const isAdded = (r: string) => added.some((a) => (typeof a === "string" ? a === r : a.test(r)));
			assert.deepEqual(seen.filter((r) => !isAdded(r)).sort(), [...c.requests].sort(), "the old tool's Garmin requests, exactly");
			assert.equal(seen.length - c.requests.length, added.length, "plus only the requests listed as added");
			assert.deepEqual(c.pick(out), asServed(c.oldOutput), "same output shape");
		});
	}

	it("covers all 18 removed tools", () => {
		const removed = new Set(CASES.map((c) => c.old.replace(/ \(.*\)$/, "")));
		removed.delete("get_weight"); // kept, but its output moved under measurements
		removed.delete("get_activity"); // kept, but activity_id became activity_ids
		assert.deepEqual([...removed].sort(), [
			"compare_activities",
			"get_activity_workouts",
			"get_body_battery",
			"get_daily_summaries",
			"get_fitness_age",
			"get_heart_rate",
			"get_hrv",
			"get_hrv_summaries",
			"get_hydration",
			"get_menstrual_cycle",
			"get_nutrition",
			"get_sleep",
			"get_sleep_summaries",
			"get_spo2",
			"get_steps",
			"get_stress",
			"get_weight_goals",
			"get_wellness_activity_summaries",
		]);
	});
});

describe("per-endpoint chunking is unchanged", () => {
	// The old tools split long ranges at each endpoint's limit: daily 365 days,
	// sleep / Body Battery / hydration 31, stress / steps 28, the rest 92.
	const S60 = "2026-01-01";
	const E60 = "2026-03-01"; // 60 days
	const spans: Record<string, string[]> = {
		daily: [q("/usersummary-service/v2/dailysummaries", { startDate: S60, endDate: E60 })],
		sleep: [
			q("/sleep-service/sleep/dailySleepSummariesByDate", { startDate: "2026-01-01", endDate: "2026-01-31" }),
			q("/sleep-service/sleep/dailySleepSummariesByDate", { startDate: "2026-02-01", endDate: "2026-03-01" }),
		],
		body_battery: [
			q("/wellness-service/wellness/bodyBattery/reports/daily", { startDate: "2026-01-01", endDate: "2026-01-31" }),
			q("/wellness-service/wellness/bodyBattery/reports/daily", { startDate: "2026-02-01", endDate: "2026-03-01" }),
		],
		hydration: ["/usersummary-service/stats/hydration/daily/2026-01-01/2026-01-31", "/usersummary-service/stats/hydration/daily/2026-02-01/2026-03-01"],
		stress: [
			"/usersummary-service/stats/stress/daily/2026-01-01/2026-01-28",
			"/usersummary-service/stats/stress/daily/2026-01-29/2026-02-25",
			"/usersummary-service/stats/stress/daily/2026-02-26/2026-03-01",
		],
		steps: [
			"/usersummary-service/stats/steps/daily/2026-01-01/2026-01-28",
			"/usersummary-service/stats/steps/daily/2026-01-29/2026-02-25",
			"/usersummary-service/stats/steps/daily/2026-02-26/2026-03-01",
		],
		hrv: [`/hrv-service/hrv/daily/${S60}/${E60}`],
		wellness_activities: [`/wellnessactivity-service/activity/summary/range/${S60}/${E60}`],
	};
	for (const [metric, expected] of Object.entries(spans)) {
		it(`${metric}: ${expected.length} request(s) for 60 days`, async () => {
			const { seen } = await call({ tool: "get_wellness_days", args: { start_date: S60, end_date: E60, metrics: [metric] }, replies: {} });
			assert.deepEqual(seen.sort(), [...expected].sort());
		});
	}

	it("several metrics in one call make each metric's own requests", async () => {
		const { seen } = await call({ tool: "get_wellness_days", args: { start_date: S60, end_date: E60, metrics: ["sleep", "stress", "daily", "hrv"] }, replies: {} });
		assert.deepEqual(seen.sort(), [...spans.sleep!, ...spans.stress!, ...spans.daily!, ...spans.hrv!].sort());
	});
});

describe("the new tools' own rules", () => {
	it("get_wellness_days: one failing metric doesn't fail the call", async () => {
		const out = await callGarminTool(
			"get_wellness_days",
			(url) => (url.pathname.includes("/stress/") ? new Response("{}", { status: 500 }) : Response.json(STEPS)),
			{ ...RANGE, metrics: ["steps", "stress"] },
		);
		assert.deepEqual(out.steps, asServed(local(STEPS)));
		assert.equal(out.stress, undefined);
		assert.match(out.unavailable[0], /^stress: .*HTTP 500/);
		assert.deepEqual(Object.keys(out), ["start_date", "end_date", "steps", "unavailable"]);
	});

	it("get_wellness_days: a failed chunk is listed per metric, the rest returned", async () => {
		const out = await callGarminTool(
			"get_wellness_days",
			(url) => (url.pathname.endsWith("/2026-01-29/2026-02-25") ? new Response("{}", { status: 500 }) : Response.json(STEPS)),
			{ start_date: "2026-01-01", end_date: "2026-03-01", metrics: ["steps"] },
		);
		assert.equal(out.steps.length, 2);
		assert.match(out.unavailable[0], /^steps 2026-01-29\.\.2026-02-25: /);
	});

	it("get_wellness_days: allows 1 to 4 metrics and keeps the 92-day limit", async () => {
		await assert.rejects(callGarminTool("get_wellness_days", () => Response.json([]), { ...RANGE, metrics: [] }));
		await assert.rejects(callGarminTool("get_wellness_days", () => Response.json([]), { ...RANGE, metrics: ["daily", "sleep", "hrv", "stress", "steps"] }));
		await assert.rejects(callGarminTool("get_wellness_days", () => Response.json([]), { start_date: "2025-01-01", end_date: "2025-12-31", metrics: ["daily"] }), /max is 92/);
	});

	it("get_wellness_days: detail='full' gives Garmin's raw records where there's a compact form", async () => {
		const out = await callGarminTool("get_wellness_days", () => Response.json([SLEEP_NIGHT]), { ...RANGE, metrics: ["sleep"], detail: "full" });
		assert.deepEqual(out.sleep, asServed([SLEEP_NIGHT]));
	});

	it("get_wellness_detail: from/to only with heart_rate, and heart_rate's window still checked", async () => {
		await assert.rejects(
			callGarminTool("get_wellness_detail", () => assert.fail("no request expected"), { ...DAY, metric: "sleep", from: "01:00" }),
			/from\/to only apply to metric 'heart_rate'; leave them out for sleep\./,
		);
		await assert.rejects(
			callGarminTool("get_wellness_detail", () => Response.json(HEART_RATE), { ...DAY, metric: "heart_rate", from: "09:00", to: "01:00" }),
			/'from' is after 'to'\. For an overnight window, call once per date\./,
		);
		const full = await callGarminTool("get_wellness_detail", () => Response.json(HEART_RATE), { ...DAY, metric: "heart_rate", detail: "full" });
		assert.deepEqual(full, asServed(HEART_RATE));
	});

	it("get_weight leaves the goal out when Garmin returns {}", async () => {
		const out = await callGarminTool(
			"get_weight",
			(url) => Response.json(url.pathname.startsWith("/goal-service/") ? {} : WEIGHT),
			RANGE,
		);
		assert.deepEqual(Object.keys(out), ["measurements"]);
	});
});

describe("get_activity and personal fields", () => {
	const PERSONAL = ["userProfileId", "userProfilePk", "userInfoDto", "displayname", "fullname", "profileImageUrl", "serialNumber", "ownerId", "ownerDisplayName", "ownerFullName", "ownerProfileImageUrl", "Test Person", "abc-display-id", "example.com", "3999999999"];
	const noneOf = (text: string) => PERSONAL.filter((p) => text.includes(p));

	it("detail='full' comes back without name, display-name ID, profile images, user IDs or serials", async () => {
		const out = await callGarminTool("get_activity", () => Response.json(ACTIVITY_FULL), { activity_ids: ["11"], detail: "full" });
		assert.deepEqual(noneOf(JSON.stringify(out)), []);
		// Kept: type keys, device models, the pool-length enum and the training data.
		assert.equal(out.activityTypeDTO.typeKey, "running");
		assert.deepEqual(out.metadataDTO.sensors[0], { manufacturer: "GARMIN", sku: "006-B0000-00", fitProductNumber: 4000, sourceType: "LOCAL", antplusDeviceType: "HEART_RATE", softwareVersion: 2.1, batteryStatus: "OK" });
		assert.equal(out.metadataDTO.manufacturer, "GARMIN");
		assert.deepEqual(out.summaryDTO.unitOfPoolLength, { unitId: 1, unitKey: "meter" });
		assert.equal(out.summaryDTO.averageHR, 150);
	});

	it("search_activities detail='full' strips them too, and keeps activityType", async () => {
		const out = await callGarminTool("search_activities", () => Response.json(SEARCH_FULL), { start_date: S, end_date: E, detail: "full" });
		assert.deepEqual(noneOf(JSON.stringify(out)), []);
		assert.deepEqual(out[0].activityType, { typeId: 1, typeKey: "running" });
		assert.equal(out[0].manufacturer, "GARMIN");
	});

	it("several IDs with full detail and workouts: each stripped, each with its workout", async () => {
		const out = await callGarminTool(
			"get_activity",
			(url) => Response.json(url.pathname.endsWith("/workouts") ? (url.pathname.includes("/11/") ? WORKOUT : []) : url.pathname.endsWith("/12") ? ACTIVITY_12 : ACTIVITY_FULL),
			{ activity_ids: ["11", "12"], detail: "full", include_workout: true },
		);
		assert.deepEqual(noneOf(JSON.stringify(out)), []);
		assert.equal(out.activities[0].workout[0].workoutName, "6x800");
		assert.equal(out.activities[1].workout, "No planned workout is linked to this activity.");
	});

	it("a missing activity is listed in unavailable; all missing fails the call", async () => {
		const out = await call({ tool: "get_activity", args: { activity_ids: ["11", "404"] }, replies: { "/activity-service/activity/11": ACTIVITY_FULL } });
		assert.equal(out.out.activities.length, 1);
		assert.match(out.out.unavailable[0], /^activity 404: /);
		await assert.rejects(call({ tool: "get_activity", args: { activity_ids: ["404", "405"] }, replies: {} }), /activity 404.*activity 405/);
	});

	it("a failed workout request is listed in unavailable and the activity still comes back", async () => {
		const out = await callGarminTool(
			"get_activity",
			(url) => (url.pathname.endsWith("/workouts") ? new Response("{}", { status: 500 }) : Response.json(ACTIVITY_FULL)),
			{ activity_ids: ["11"], include_workout: true },
		);
		assert.equal(out.activityId, 11);
		assert.equal(out.workout, undefined);
		assert.match(out.unavailable[0], /^workout for activity 11: .*HTTP 500/);
	});

	it("one ID returns the activity itself, not wrapped; 1-5 IDs allowed", async () => {
		const out = await callGarminTool("get_activity", () => Response.json(ACTIVITY_FULL), { activity_ids: ["11"] });
		assert.equal(out.activityId, 11);
		assert.equal(out.activities, undefined);
		await assert.rejects(callGarminTool("get_activity", () => Response.json(ACTIVITY_FULL), { activity_ids: [] }));
		await assert.rejects(callGarminTool("get_activity", () => Response.json(ACTIVITY_FULL), { activity_ids: ["1", "2", "3", "4", "5", "6"] }));
	});
});
