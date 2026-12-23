// The MCP server itself: tools, prompts and instructions. Shared by the
// Cloudflare Worker (src/index.ts) and the local stdio entrypoint
// (src/stdio.ts), so keep this file free of Worker-only imports.
import { McpServer } from "@modelcontextprotocol/server";
import type { GarminClient } from "./garmin.ts";
import { registerGarminPrompts } from "./prompts.ts";
import { registerGarminTools, type ToolOptions } from "./tools.ts";

/** Reported to clients as serverInfo.version. Must match package.json (test/version.test.ts). */
export const SERVER_VERSION = "2.1.0";

const INSTRUCTIONS =
	"Read-only access to the user's own Garmin Connect data. Dates are the user's local calendar dates (YYYY-MM-DD). " +
	"Pick the smallest tool that answers the question, usually in one call: " +
	"'how am I / recovered / ready to train / how did I sleep last night' -> get_readiness (defaults to today); " +
	"trends in sleep, resting HR, HRV, stress, steps or Body Battery over weeks or months -> summarize_wellness (set include to just the sources needed); " +
	"VO2 max ('is my VO2 max going up', cycling VO2 max), fitness level or fitness age -> get_fitness (sport 'running' or 'cycling' for one series); " +
	"training totals, distances, paces or trends -> summarize_activities; " +
	"'am I building too fast', load ramp, or comparing one training block with the last -> summarize_activities with group_by 'week' (load_trend: weekly load, % change, acute:chronic ratio, flags); " +
	"weekday patterns -> group_by 'weekday'; " +
	"specific workouts, longest or fastest -> search_activities (sort_by), then get_activity (one ID, or 2-5 to compare side by side; include_workout for the planned workout); " +
	"whether sleep, HRV or Body Battery relate to how the user performs -> analyze_recovery_impact (defaults to running; pass activity_type for another sport, e.g. cycling); " +
	"how does my cycle / period affect my sleep, HRV, resting HR, stress, energy, training or performance -> analyze_cycle_impact (set factors to what's asked; energy is body_battery); one day's cycle tracking -> get_wellness_detail (metric 'menstrual_cycle'); " +
	"personal bests / PRs across activities ('my 5k PB', 'fastest half this year') or race time estimates -> get_personal_bests (defaults to running; pass activity_type for another, e.g. walking or hiking); " +
	"per-km or per-mile splits, laps or interval reps, fastest 1 km/5 km/10 km within a run, time in HR zones, HR drift, or power ('my 20 min power', NP, TSS) for one activity -> get_activity_analysis (get_activity's splitSummaries are only warm-up/active/cool-down totals, not km splits); " +
	"'am I getting stronger', 'is my bench going up', 'top set over the last 8 weeks' or how a lift has changed -> get_strength_progress (detail 'sets' for top sets and estimated 1RM); " +
	"day-by-day values for a short range (daily summary, sleep, HRV, Body Battery, stress, steps, hydration) -> get_wellness_days (metrics: up to 4 per call); " +
	"one night or one day in detail (a night's sleep or HRV readings, intraday heart rate, SpO2, food log) -> get_wellness_detail; weight and weight goal -> get_weight. " +
	"Prefer period (e.g. last_30_days, this_month, last_week) and 'today'/'yesterday' over computing dates: they resolve in the user's time zone. " +
	"Tools return compact, readable fields by default; only pass detail='full' when a needed field is missing. Long ranges are split automatically, so don't chunk them yourself. " +
	"Times are already the user's local wall-clock time ('YYYY-MM-DD HH:MM', or HH:MM within a day): report them as given and never add or subtract a UTC offset. " +
	"SCOPE: these tools are the complete Garmin Personal API. It covers daily summaries, sleep, HRV, Body Battery, stress, heart rate, steps, all-day wellness activity summaries, SpO2, VO2 max (running/walking and cycling) and fitness age, weight and weight goals, hydration, nutrition, menstrual cycle, profile/HR zones and recorded activities (summary, detail, and splits/laps/best efforts/HR zones/power and strength sets from the activity file). " +
	"It does NOT include golf scorecards or shot data, Garmin's own training status/readiness score, training plans, Garmin's race predictor, Garmin's official personal records (get_personal_bests computes them, and race estimates, from activity files instead), courses, gear, badges, challenges, or social data. " +
	"If the user asks about any of those, say the Garmin Personal API doesn't provide it, offer what the available tools can show instead, and do not call tools hoping to find it.";

/**
 * Builds the Garmin MCP server. `makeClient` is called lazily, on the first
 * tool call, so listing tools and prompts never needs a real API key.
 */
export function createGarminServer(makeClient: () => GarminClient, options: ToolOptions = {}): McpServer {
	const updateLine = options.update?.instructionsLine();
	const server = new McpServer(
		{ name: "garmin", version: SERVER_VERSION },
		{ instructions: updateLine ? `${INSTRUCTIONS} ${updateLine}` : INSTRUCTIONS },
	);

	// Every input schema would otherwise start with "$schema": "https://json-schema.org/draft/2020-12/schema"
	// (57 characters a tool). The MCP spec already assumes that draft, and models don't need it.
	const register = server.registerTool.bind(server);
	server.registerTool = ((name: string, config: { inputSchema?: unknown }, cb: unknown) =>
		(register as (...a: unknown[]) => unknown)(name, { ...config, inputSchema: withoutDraftKey(config.inputSchema) }, cb)) as typeof server.registerTool;

	let client: GarminClient | undefined;
	registerGarminTools(server, () => {
		client ??= makeClient();
		return client;
	}, options);
	registerGarminPrompts(server);
	return server;
}

type StandardJson = { input: (o: unknown) => Record<string, unknown>; output: (o: unknown) => Record<string, unknown> };

/** The same schema (same validation), listed without its "$schema" key. */
function withoutDraftKey<T>(schema: T): T {
	const std = (schema as { "~standard"?: { jsonSchema?: StandardJson } } | undefined)?.["~standard"];
	if (!std?.jsonSchema) return schema;
	const json = std.jsonSchema;
	const drop = (o: Record<string, unknown>) => {
		const { $schema: _, ...rest } = o;
		return rest;
	};
	Object.defineProperty(schema, "~standard", {
		configurable: true,
		value: { ...std, jsonSchema: { input: (o: unknown) => drop(json.input(o)), output: (o: unknown) => drop(json.output(o)) } },
	});
	return schema;
}
