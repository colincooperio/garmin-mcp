**15 tools instead of 30, VO2 max, and every Garmin sport filterable.**

**Cloud:** no new settings or secrets. Run `npm run update` to deploy.
**Claude Desktop:** install the new `.mcpb`. Your app may ask you to approve the new tools once.

## New
- **VO2 max.** Ask "is my VO2 max going up?". `get_fitness` returns Garmin's VO2 max for running/walking and for cycling, back to when your watch first recorded it (up to 10 years per call), with the trend by day, week or month, plus your fitness age. `get_readiness` now includes your latest VO2 max, and `summarize_wellness` can add it per period (`include: ["vo2max"]`). Cycling VO2 max only exists for rides recorded with power and heart rate.
- **Any Garmin sport, from Garmin's own list.** `activity_type` and `activity_subtype` now take any of Garmin's activity types (16 top-level types and every subtype: golf, tennis, open water swimming, paddleboarding and so on), read from Garmin and cached for a week. A typo gets the closest valid keys back (`tenis` suggests `tennis_v2`) instead of an empty result. If Garmin's list can't be read, a built-in list is used.
- **Less personal data in full detail.** `detail: "full"` on `get_activity` and `search_activities` still leaves out your name, profile picture links, user IDs and device serial numbers. Device models and all training data stay.
- **A clear message when no workout is linked.** `get_activity` with `include_workout` says "No planned workout is linked to this activity." instead of returning an empty list.

## Improved
- **15 tools instead of 30.** Related tools are merged, so the model picks the right one more often:
  - `get_wellness_days`: day-by-day daily summary, sleep, HRV, Body Battery, stress, steps, hydration and wellness activities, up to 4 in one call. If one fails, the rest still come back.
  - `get_wellness_day`: one day of sleep, HRV, heart rate (with an optional time window), SpO2, nutrition or cycle tracking.
  - `get_activity`: one activity, or 2-5 side by side, optionally with the planned workout.
  - `get_weight`: measurements and the weight goal together.
  Each makes exactly the Garmin requests the old tools made and returns the same data; a test checks every old tool against its replacement.
- **Tool definitions are 24% smaller** (39,119 → 29,764 characters), so less of every conversation goes on loading them.

## Privacy
- **A daily usage ping.** Installs now also download a tiny `daily-<type>.json` file from the latest GitHub release once per UTC day, alongside the existing weekly, monthly and install files. Same rules as those: no ID, nothing about you or your Garmin data, just a plain download that GitHub counts, and it's off whenever the update check is off. Until now the daily user count came from the daily update check, which every version since 1.4.0 makes and anyone can fetch, so it counted update checks rather than users. The daily ping makes it a real count.

## Fixed
- **Filtering by tennis or rowing found nothing.** Garmin replaced those keys with `tennis_v2` and `rowing_v2`, and the old keys silently match no activities. They now map to the new keys automatically.

## If you used tool names
18 tools were removed: 8 are now `get_wellness_days`, 6 are now `get_wellness_day`, and `get_fitness_age`, `get_weight_goals`, `compare_activities` and `get_activity_workouts` were folded into `get_fitness`, `get_weight` and `get_activity`. Prompts, notes or scripts that name one need the new name. `get_weight` and `get_activity` are still there but take or return something different, so they're listed too (marked *kept*):

| 1.6.0 | 2.0.0 |
| --- | --- |
| `get_daily_summaries` | `get_wellness_days` with `metrics: ["daily"]` |
| `get_sleep_summaries` | `get_wellness_days` with `metrics: ["sleep"]` |
| `get_hrv_summaries` | `get_wellness_days` with `metrics: ["hrv"]` |
| `get_body_battery` | `get_wellness_days` with `metrics: ["body_battery"]` |
| `get_stress` | `get_wellness_days` with `metrics: ["stress"]` |
| `get_steps` | `get_wellness_days` with `metrics: ["steps"]` |
| `get_hydration` | `get_wellness_days` with `metrics: ["hydration"]` |
| `get_wellness_activity_summaries` | `get_wellness_days` with `metrics: ["wellness_activities"]` |
| `get_sleep` | `get_wellness_day` with `metric: "sleep"` |
| `get_hrv` | `get_wellness_day` with `metric: "hrv"` |
| `get_heart_rate` | `get_wellness_day` with `metric: "heart_rate"` (`from`/`to` as before) |
| `get_spo2` | `get_wellness_day` with `metric: "spo2"` |
| `get_nutrition` | `get_wellness_day` with `metric: "nutrition"` |
| `get_menstrual_cycle` | `get_wellness_day` with `metric: "menstrual_cycle"` |
| `get_weight` (*kept*) | `get_weight`: the measurements are now under `measurements` |
| `get_weight_goals` | `get_weight`: the goal is under `goal` |
| `get_fitness_age` | `get_fitness`: fitness age is under `fitness_age` |
| `get_activity` (*kept*, `activity_id`) | `get_activity` with `activity_ids: ["<id>"]` |
| `compare_activities` | `get_activity` with 2-5 `activity_ids` |
| `get_activity_workouts` | `get_activity` with `include_workout: true` |

`get_wellness_days` returns `{ start_date, end_date, <metric>: rows }` rather than a bare list. The other tools are unchanged: `get_readiness`, `summarize_wellness`, `get_profile`, `search_activities`, `summarize_activities`, `get_personal_bests`, `analyze_recovery_impact`, `analyze_cycle_impact`, `get_activity_analysis`, `get_strength_progress`.

**Full Changelog**: https://github.com/colincooperio/garmin-mcp/compare/v1.6.0...v2.0.0
