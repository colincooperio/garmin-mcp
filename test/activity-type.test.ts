import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ACTIVITY_TYPES_PATH,
	activityTypeParams,
	closestTypeKeys,
	explainTypeError,
	FALLBACK_ACTIVITY_TYPES,
	loadActivityTypes,
	parseActivityTypes,
} from "../src/activities.ts";
import { _resetCachesForTests, GarminApiError, GarminClient } from "../src/garmin.ts";
import { MemoryKV } from "../src/memory-kv.ts";
import { activityTypesFixture, callGarminTool } from "./tool-harness.ts";

const ACTIVITY_SUBTYPES = FALLBACK_ACTIVITY_TYPES.subtypes;
/** Garmin's real list, from the fixture. */
const GARMIN_TYPES = parseActivityTypes(activityTypesFixture)!;
const SEARCH = "/activitylist-service/activities/search/activities";

/** Answers the type list with the fixture, or with `typesStatus` when given. */
const typesReply = (typesStatus?: number) =>
	typesStatus === undefined ? Response.json(activityTypesFixture) : new Response("{}", { status: typesStatus });

/** Runs a tool against an empty Garmin account and returns the activity searches it made. */
async function searches(tool: string, args: object, typesStatus?: number): Promise<URLSearchParams[]> {
	const seen: URLSearchParams[] = [];
	await callGarminTool(
		tool,
		(url) => {
			if (url.pathname === ACTIVITY_TYPES_PATH) return typesReply(typesStatus);
			if (url.pathname === SEARCH) seen.push(url.searchParams);
			return Response.json([]);
		},
		args,
	);
	assert.ok(seen.length > 0, `${tool} made no activity search`);
	return seen;
}

describe("activityTypeParams with the fallback list", () => {
	it("leaves parent types and correct type/subtype pairs alone", () => {
		for (const t of ["running", "cycling", "swimming", "walking", "hiking", "fitness_equipment"]) {
			assert.deepEqual(activityTypeParams(t), { activityType: t, activitySubType: undefined });
		}
		assert.deepEqual(activityTypeParams("running", "trail_running"), { activityType: "running", activitySubType: "trail_running" });
		assert.deepEqual(activityTypeParams(undefined, "strength_training"), { activityType: undefined, activitySubType: "strength_training" });
		assert.deepEqual(activityTypeParams(), { activityType: undefined, activitySubType: undefined });
	});

	it("moves every known subtype out of activityType, with no parent", () => {
		for (const t of ACTIVITY_SUBTYPES.keys()) assert.deepEqual(activityTypeParams(t), { activityType: undefined, activitySubType: t });
	});

	it("lets an explicit subtype win over one given as the type", () => {
		assert.deepEqual(activityTypeParams("strength_training", "yoga"), { activityType: undefined, activitySubType: "yoga" });
		assert.deepEqual(activityTypeParams("strength_training", "strength_training"), {
			activityType: undefined,
			activitySubType: "strength_training",
		});
	});

	it("reads road_cycling as Garmin's road_biking, in either field", () => {
		assert.deepEqual(activityTypeParams("road_cycling"), { activityType: undefined, activitySubType: "road_biking" });
		assert.deepEqual(activityTypeParams("cycling", "road_cycling"), { activityType: "cycling", activitySubType: "road_biking" });
	});

	it("accepts each subtype under its own parent and rejects it under another, naming the valid form", () => {
		for (const [sub, parent] of ACTIVITY_SUBTYPES) {
			assert.deepEqual(activityTypeParams(parent, sub), { activityType: parent, activitySubType: sub });
			const wrong = parent === "cycling" ? "running" : "cycling";
			assert.throws(
				() => activityTypeParams(wrong, sub),
				new GarminApiError(`${sub} is not a subtype of ${wrong}. Pass activity_subtype ${sub} on its own, or with activity_type ${parent}.`),
			);
		}
	});

	it("rejects a parent type passed as the subtype", () => {
		for (const type of [undefined, "running", "strength_training"]) {
			assert.throws(() => activityTypeParams(type, "running"), /running is a type, not a subtype; pass it as activity_type/);
		}
	});

	it("explains a 400 for keys it doesn't know, and leaves other errors alone", () => {
		const bad = new GarminApiError("raw", 400);
		const told = explainTypeError(bad, { activityType: "curling" }) as GarminApiError;
		assert.match(told.message, /doesn't accept activity_type curling\. activity_type takes a type /, "nothing close: no suggestions");
		const typo = explainTypeError(bad, { activitySubType: "trail_runing" }) as GarminApiError;
		assert.match(typo.message, /Closest valid keys for trail_runing: trail_running \(subtype of running\), track_running \(subtype of running\)\. activity_type takes /);
		assert.match(told.message, /activity_type takes a type \(running, cycling, swimming, walking, hiking, fitness_equipment\)/);
		assert.equal(told.status, 400);
		assert.equal(explainTypeError(bad, { startDate: "2026-01-01" }), bad, "no type in the search");
		const limited = new GarminApiError("slow", 429);
		assert.equal(explainTypeError(limited, { activityType: "running" }), limited);
	});

	it("passes unknown keys through, including names on Object.prototype", () => {
		assert.deepEqual(activityTypeParams("winter_sports", "new_subtype"), { activityType: "winter_sports", activitySubType: "new_subtype" });
		assert.equal(activityTypeParams("constructor").activityType, "constructor");
	});

	it("searches rowing as rowing_v2, the key Garmin's list has", () => {
		assert.deepEqual(activityTypeParams("rowing"), { activityType: undefined, activitySubType: "rowing_v2" });
	});
});

describe("parseActivityTypes", () => {
	it("reads Garmin's list: parent keys, subtype keys and each subtype's parent", () => {
		assert.equal(GARMIN_TYPES.source, "garmin");
		assert.equal(GARMIN_TYPES.parents.size, 16);
		assert.equal(GARMIN_TYPES.subtypes.size, 139);
		for (const p of ["running", "cycling", "swimming", "walking", "hiking", "fitness_equipment", "racket_sports", "water_sports", "other"]) {
			assert.ok(GARMIN_TYPES.parents.has(p), p);
		}
		assert.equal(GARMIN_TYPES.subtypes.get("strength_training"), "fitness_equipment");
		assert.equal(GARMIN_TYPES.subtypes.get("golf"), "other");
		assert.equal(GARMIN_TYPES.subtypes.get("tennis_v2"), "racket_sports");
		assert.equal(GARMIN_TYPES.subtypes.get("open_water_swimming"), "swimming");
	});

	it("still knows every key of the fallback list, under the same parent", () => {
		for (const p of FALLBACK_ACTIVITY_TYPES.parents) assert.ok(GARMIN_TYPES.parents.has(p), p);
		for (const [sub, parent] of FALLBACK_ACTIVITY_TYPES.subtypes) assert.equal(GARMIN_TYPES.subtypes.get(sub), parent, sub);
	});

	it("rejects anything that isn't a list of { key, parent? }", () => {
		for (const raw of [null, {}, "x", [], [{ key: "running" }], [{ key: 1 }, null], [{ key: "a", parent: 5 }], [{ key: "bad key", parent: "y" }]]) {
			assert.equal(parseActivityTypes(raw), undefined, JSON.stringify(raw));
		}
	});

	it("skips a malformed entry rather than dropping the whole list", () => {
		const t = parseActivityTypes([{ key: "running" }, { key: "trail_running", parent: "running" }, { key: 7 }, { key: "x y", parent: "running" }, null]);
		assert.deepEqual([...t!.parents], ["running"]);
		assert.deepEqual([...t!.subtypes], [["trail_running", "running"]]);
	});
});

describe("activityTypeParams with Garmin's list", () => {
	const p = (type?: string, subtype?: string) => activityTypeParams(type, subtype, GARMIN_TYPES);

	it("takes every parent as the type, and every subtype as the type, the subtype or under its own parent", () => {
		for (const t of GARMIN_TYPES.parents) assert.deepEqual(p(t), { activityType: t, activitySubType: undefined });
		for (const [sub, parent] of GARMIN_TYPES.subtypes) {
			assert.deepEqual(p(sub), { activityType: undefined, activitySubType: sub });
			assert.deepEqual(p(undefined, sub), { activityType: undefined, activitySubType: sub });
			assert.deepEqual(p(parent, sub), { activityType: parent, activitySubType: sub });
		}
	});

	it("rejects a subtype under another parent, naming the valid form", () => {
		assert.throws(
			() => p("running", "golf"),
			new GarminApiError("golf is not a subtype of running. Pass activity_subtype golf on its own, or with activity_type other."),
		);
	});

	it("reads old names as the _v2 keys that replaced them, and road_cycling as road_biking", () => {
		assert.deepEqual(p("tennis"), { activityType: undefined, activitySubType: "tennis_v2" });
		assert.deepEqual(p(undefined, "rowing"), { activityType: undefined, activitySubType: "rowing_v2" });
		assert.deepEqual(p("racket_sports", "tennis"), { activityType: "racket_sports", activitySubType: "tennis_v2" });
		assert.deepEqual(p("road_cycling"), { activityType: undefined, activitySubType: "road_biking" });
	});

	const TOP_LEVEL =
		"cycling, diving, fitness_equipment, hiking, multi_sport, other, para_sports, racket_sports, running, safety, steps, swimming, team_sports, walking, water_sports, winter_sports";

	it("suggests the closest key first, saying whether each is a type or a subtype", () => {
		assert.throws(
			() => p("tenis"),
			new GarminApiError(
				"tenis is not a Garmin activity type key. Closest: tennis_v2 (subtype of racket_sports). " +
					"A type goes in activity_type; a subtype in activity_subtype, or in activity_type on its own.",
			),
		);
		assert.throws(() => p("row"), /^GarminApiError: row is not a Garmin activity type key\. Closest: rowing_v2 \(subtype of water_sports\), indoor_rowing /);
		assert.throws(() => p("runing"), /Closest: running \(type\)\. /);
	});

	it("says there's no such type and lists the 16 top-level types when nothing is close", () => {
		for (const key of ["curling", "constructor"]) {
			assert.throws(
				() => p(key),
				new GarminApiError(
					`There is no Garmin activity type ${key}, and no key is close. Garmin's top-level types: ${TOP_LEVEL}. ` +
						"A type goes in activity_type; a subtype in activity_subtype, or in activity_type on its own.",
				),
			);
		}
		assert.equal(TOP_LEVEL.split(", ").length, 16);
	});

	it("ranks the alias or same key first, then keys starting with it, then containing it, then a typo away", () => {
		const keys = (q: string, field: "activity_type" | "activity_subtype" = "activity_type") =>
			closestTypeKeys(q, GARMIN_TYPES, field).map((l) => l.split(" ")[0]);
		assert.deepEqual(keys("road_cycling"), ["road_biking", "hand_cycling"]);
		assert.deepEqual(keys("Tennis"), ["tennis_v2", "table_tennis", "platform_tennis"], "case and _v2 ignored");
		assert.deepEqual(keys("run"), ["running", "runToBikeTransition_v2", "ultra_run", "virtual_run", "obstacle_run"], "at most 5");
		assert.deepEqual(keys("yogo"), ["yoga"]);
		// One edit, or a quarter of the length: skiing's nearest by spelling (sailing_v2, 2 edits) isn't offered.
		assert.ok(!keys("skiing").includes("sailing_v2"));
		assert.deepEqual(keys("padel"), []);
	});

	it("rejects an unknown subtype, suggesting only subtypes", () => {
		assert.throws(() => p("running", "trail_runing"), /^GarminApiError: trail_runing is not a Garmin activity subtype key\. Closest: trail_running \(subtype of running\), track_running \(subtype of running\)\. /);
		const listed = closestTypeKeys("run", GARMIN_TYPES, "activity_subtype");
		assert.equal(listed.length, 5);
		assert.ok(listed.every((l) => l.includes("(subtype of ")), listed.join());
		assert.throws(() => p(undefined, "runing"), /There is no Garmin activity subtype runing, and no key is close\. Garmin's top-level types: cycling, /);
	});

	it("still rejects a parent type passed as the subtype", () => {
		assert.throws(() => p(undefined, "racket_sports"), /racket_sports is a type, not a subtype; pass it as activity_type/);
	});

	it("explains a 400 Garmin still gives for a known key without suggestions", () => {
		const told = explainTypeError(new GarminApiError("raw", 400), { activityType: "multi_sport" }, GARMIN_TYPES) as GarminApiError;
		assert.match(told.message, /doesn't accept activity_type multi_sport\. activity_type takes a type \(cycling, diving, /);
		assert.doesNotMatch(told.message, /Closest/);
	});
});

describe("loadActivityTypes", () => {
	const client = (kv: MemoryKV, reply: () => Response, hits: string[]) => {
		_resetCachesForTests();
		const jwt = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 86_400 })).toString("base64url")}.s`;
		return new GarminClient({
			apiKey: "k",
			kv,
			fetch: async (input) => {
				const url = new URL(String(input));
				if (url.pathname.endsWith("/token")) return new Response(jwt);
				hits.push(url.pathname);
				return reply();
			},
		});
	};

	it("loads Garmin's list once and serves it from the cache for later clients", async () => {
		const kv = new MemoryKV();
		const hits: string[] = [];
		const first = await loadActivityTypes(client(kv, () => Response.json(activityTypesFixture), hits));
		const again = await loadActivityTypes(client(kv, () => assert.fail("expected the cached list"), hits));
		assert.equal(first.source, "garmin");
		assert.deepEqual(again, first);
		assert.deepEqual(hits, [ACTIVITY_TYPES_PATH]);
	});

	it("falls back to the built-in list when the call fails or returns something else, and doesn't cache that", async () => {
		const kv = new MemoryKV();
		const hits: string[] = [];
		for (const reply of [() => new Response("{}", { status: 500 }), () => Response.json({ nope: true }), () => new Response("<html>")]) {
			assert.equal(await loadActivityTypes(client(kv, reply, hits)), FALLBACK_ACTIVITY_TYPES);
		}
		assert.equal((await loadActivityTypes(client(kv, () => Response.json(activityTypesFixture), hits))).source, "garmin");
	});
});

describe("tools taking activity_type", () => {
	const range = { start_date: "2026-01-01", end_date: "2026-01-31" };
	const cases: [string, object][] = [
		["search_activities", {}],
		["summarize_activities", range],
		["get_personal_bests", range],
		["analyze_recovery_impact", range],
	];
	for (const [tool, args] of cases) {
		it(`${tool} sends strength_training as a subtype only`, async () => {
			for (const p of await searches(tool, { ...args, activity_type: "strength_training" })) {
				assert.equal(p.get("activityType"), null);
				assert.equal(p.get("activitySubType"), "strength_training");
			}
		});
		it(`${tool} still sends a parent type as the type`, async () => {
			for (const p of await searches(tool, { ...args, activity_type: "running" })) {
				assert.equal(p.get("activityType"), "running");
				assert.equal(p.get("activitySubType"), null);
			}
		});
	}

	for (const [tool, args] of cases) {
		it(`${tool} rejects an unknown type before searching, naming the closest keys`, async () => {
			await assert.rejects(
				callGarminTool(
					tool,
					(url) => (url.pathname === ACTIVITY_TYPES_PATH ? typesReply() : assert.fail(`no search expected: ${url.pathname}`)),
					{ ...args, activity_type: "curling" },
				),
				/There is no Garmin activity type curling, and no key is close\. Garmin's top-level types: cycling, diving, /,
			);
		});
		it(`${tool} still searches when the type list fails (HTTP 500), and explains Garmin's 400`, async () => {
			const seen: string[] = [];
			await assert.rejects(
				callGarminTool(
					tool,
					(url) => {
						if (url.pathname === ACTIVITY_TYPES_PATH) return typesReply(500);
						if (url.pathname === SEARCH) {
							seen.push(url.searchParams.get("activityType") ?? "");
							return new Response("{}", { status: 400 });
						}
						return Response.json([]);
					},
					{ ...args, activity_type: "curling" },
				),
				/doesn't accept activity_type curling\. activity_type takes a type \(running, /,
			);
			assert.ok(seen.includes("curling"), "the unknown key went to Garmin as given");
		});
		it(`${tool} searches a sport outside the six parents, e.g. golf, as its subtype`, async () => {
			for (const q of await searches(tool, { ...args, activity_type: "golf" })) {
				assert.equal(q.get("activityType"), null);
				assert.equal(q.get("activitySubType"), "golf");
			}
		});
	}

	it("with the type list down (HTTP 500), still fixes a subtype passed as the type", async () => {
		for (const q of await searches("search_activities", { activity_type: "strength_training" }, 500)) {
			assert.equal(q.get("activityType"), null);
			assert.equal(q.get("activitySubType"), "strength_training");
		}
	});

	it("searches tennis as tennis_v2 and accepts _v2 keys as given", async () => {
		for (const [type, sub] of [["tennis", undefined], [undefined, "tennis_v2"], ["racket_sports", "tennis"]]) {
			const [q] = await searches("search_activities", { activity_type: type, activity_subtype: sub });
			assert.equal(q!.get("activitySubType"), "tennis_v2");
		}
	});

	it("doesn't load the type list for a search without a type", async () => {
		await callGarminTool(
			"search_activities",
			(url) => (url.pathname === ACTIVITY_TYPES_PATH ? assert.fail("type list not needed") : Response.json([])),
			{},
		);
	});

	it("gives the clear error without searching for a known mismatch", async () => {
		for (const tool of ["search_activities", "summarize_activities"]) {
			await assert.rejects(
				callGarminTool(
					tool,
					(url) => (url.pathname === ACTIVITY_TYPES_PATH ? typesReply() : assert.fail("no search expected")),
					{ ...range, activity_type: "cycling", activity_subtype: "strength_training" },
				),
				/strength_training is not a subtype of cycling\. Pass activity_subtype strength_training on its own, or with activity_type fitness_equipment\./,
			);
		}
	});

	it("covers the lead-in search for the load trend too", async () => {
		const all = await searches("summarize_activities", { ...range, group_by: "week", activity_type: "strength_training" });
		assert.ok(all.some((p) => p.get("endDate") === "2025-12-31"), "expected the 28-day lead-in search");
		assert.ok(all.every((p) => p.get("activitySubType") === "strength_training" && !p.has("activityType")));
	});
});
