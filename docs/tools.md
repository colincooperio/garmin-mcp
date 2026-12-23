# Tools

[← Back to the README](../README.md)

All tools are read-only. Ranges can be up to 92 days (366 for the
`summarize_*` tools, 10 years for `get_fitness`). Every range tool also takes
`period`, and single-day tools take `today` or `yesterday`. For the `summarize_*` tools, a `start_date`
on its own means "since then": the range ends today.

## By sport

Health and recovery tools work whatever you do. For activities, you get:

| Sport | What you can ask about |
| --- | --- |
| Every activity | Totals and trends, heart rate and time in zones, training load, the watch's laps, side-by-side comparison |
| Running, walking, hiking | Also pace, splits, best efforts, first- vs second-half drift, personal bests; power when recorded. Running adds race time estimates and the link between recovery and performance |
| Cycling, including e-bikes | Also speed, splits, best efforts, drift, power, and IF and TSS if you give your FTP |
| Strength | Also sets, reps, weight and volume per exercise, top sets and estimated 1RM |
| Swimming, rowing and others | Pool swims: totals and the watch's laps. Open-water swims with GPS: splits and best efforts. Rowing: splits, best efforts, and first- vs second-half drift (speed and heart rate). |

`activity_type` takes any of Garmin's 16 top-level types (running, cycling,
swimming, walking, hiking, fitness_equipment, racket_sports, water_sports and
so on) or any narrower sport; `activity_subtype` takes any subtype, such as
trail_running, road_biking or golf. The list comes from Garmin, so new sports
work as soon as Garmin adds them. Sports Garmin has replaced with a `_v2` key,
such as tennis and rowing, map to the new key automatically.

Some tools are built around running because pace, splits and race times suit it.
They say so below.

## Start here

These answer common questions in one call with a small response:

| Tool                    | Answers                                                                                                                                                                                                        |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_readiness`         | "How recovered am I?", "How did I sleep?": that night's sleep, HRV vs baseline, resting HR, Body Battery, each against your previous 7 days; training load; latest VO2 max; the last 3 days of training        |
| `summarize_wellness`    | Sleep, resting HR, HRV, stress, steps and Body Battery trends (and VO2 max if asked): by week, month, weekday or overall                                                                                       |
| `get_fitness`           | "Is my VO2 max going up?": Garmin's VO2 max for running/walking and cycling over up to 10 years, with the trend, plus fitness age                                                                              |
| `summarize_activities`  | Training totals: distance, time, pace, HR, training load and time in HR zones, by week, month, weekday or overall. By week or month, also the load trend: change on the previous period, acute:chronic ratio and flags for a fast build |
| `get_activity_analysis` | One activity from its original FIT file, with what fits its sport: time in HR zones as the watch recorded it, the watch's laps and workout reps, per-km or per-mile splits, best efforts (1 km to marathon), first- vs second-half drift, and power (average, normalized, best 5 s to 60 min; for rides, IF and TSS if you give your FTP) |
| `get_personal_bests`    | Running by default: your fastest 1 km, 1 mile, 5 km, 10 km, half and marathon across many activities, with the next two best, plus race time estimates (Riegel). Computed from your activity files, not Garmin's official records |
| `get_strength_progress` | "Is my bench going up?": sets, reps, max weight and volume per exercise and session, with the trend; optionally each session's sets, top set and estimated 1RM. See [Strength training](#strength-training) |
| `analyze_cycle_impact`  | "How does my cycle affect my sleep / HRV / training?": each factor by cycle phase against your own average, how consistent that is across cycles, and a confidence level. See [Menstrual cycle](#how-does-my-menstrual-cycle-affect-my-sleep-recovery-or-training) |
| `analyze_recovery_impact` | Running by default: whether sleep, HRV or Body Battery relate to how you run: runs after your best third of nights against your worst third, compared at the same heart rate (against your own speed-for-HR line), with each group's HR, a correlation, and an honest "not enough data" |

## Detail

Compact by default; pass `detail: "full"` for Garmin's raw data.

| Tool                                    | Data                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_wellness_days`                     | Day-by-day rows over a range, up to 4 metrics per call: `daily` (steps, calories, HR, intensity minutes, stress, Body Battery), `sleep` (hours by stage, score, HR, respiration, SpO2, sleep need and what drove it), `hrv`, `body_battery` (with the day's key readings), `stress`, `steps`, `hydration`, `wellness_activities` |
| `get_wellness_detail`                   | One day for one metric: `sleep`, `hrv` (the night's readings), `heart_rate` (hourly min/avg/max, plus every reading in a `from`/`to` window if given), `spo2`, `nutrition`, `menstrual_cycle`                                                                                                                                    |
| `get_weight`                            | Measurements over a range, plus the weight goal in effect                                                                                                                                                                                                                                                                        |
| `search_activities`                     | Individual activities, filterable by type, subtype, race, distance, duration, elevation gain, name and area, sortable by distance or speed                                                                                                                                                                                       |
| `get_activity`                          | One activity in detail, or 2–5 of any kind side by side; optionally the planned workout linked to each                                                                                                                                                                                                                         |
| `get_profile`                           | Units, time zone and heart-rate zones                                                                                                                                                                                                                                                                                            |

Together these cover every endpoint in
[Garmin's Personal API spec](https://developer.garmin.com/gc-developer-program/personal/swagger-docs/),
including the activity file download that `get_activity_analysis`,
`get_personal_bests` and `get_strength_progress` read.
There's deliberately no "GET any path" tool: with one, the model guessed at
endpoints that don't exist and wasted calls.

## Training load

The acute:chronic ratio compares the last 7 days with the average week of the
last 28. Garmin's own Training Status isn't in the Personal API, so the server
computes it from the best measure every activity in the window has, and says
which it used:

1. Garmin's per-activity training load, on watches that record it
2. Heart-rate zone load (minutes in each zone × zone number), on any watch or strap with heart rate
3. Moving minutes, when there's no heart-rate data

It uses one measure for the whole window, because mixing them would make the
ratio meaningless. Treat it as a guide, not Garmin's figure.

`summarize_activities` by week or month shows the same ratio at the end of each
period, with the load's change on the previous period. It flags a ratio above
1.3 or a rise of more than 30%, and fetches the 28 days before your range so
the first period's ratio is real.

## Strength training

Ask, for example, _"Is my bench press going up?"_, _"What's my estimated 1RM
on squats?"_ or _"How has my training volume changed over the last 8 weeks?"_

Log reps and weight on the watch, or add them to the activity in Garmin Connect
afterwards. Use a Connect workout, or on watches that support it, choose the
exercise when you finish a set: without one, sets often have no name and are
listed as unidentified.

Trends come from Garmin's summary of each session, so they include edits made
in Connect. Individual sets, top sets and estimated 1RM come from the watch's
own file, which never changes. If the two differ, you get the summary's figures
and a note instead. The targets in a planned workout are never counted as done.

## Running: personal bests and race estimates

The Personal API has no personal records, so `get_personal_bests` works them
out from your activity files: the fastest continuous stretch of each distance
within each activity, then the fastest across them. It reads the newest 150 matching
activities per call and skips manual entries and imports, which have no file.

The first call over a long range is slow, because each activity's file is
downloaded once (later calls use the cache). If it runs out of time, or Garmin
rate-limits it, the result starts with `"complete": false` and a status line,
and the bests are labelled provisional, so your AI app knows to call again (it
carries on where it stopped) rather than present them as final. The cloud
version downloads at most 15 files per call to stay within Cloudflare's
free-plan limits, so filling the cache for a full year takes several calls.

Race estimates look at the last 90 days of the range. If you ran the race
distance itself, your best time there is shown, since an actual result beats
any formula. Otherwise the estimate uses Riegel's formula (T2 = T1 ×
(D2/D1)^1.06) from your fastest effort at the closest distance you ran (5 km
or more), because it's most accurate over short jumps. When two distances are
about equally close, the more recent effort is used. It never projects more
than 4× up or down. They're estimates, not Garmin's race predictor.

## Running: recovery and performance

`analyze_recovery_impact` pairs each run with the night before it and asks
whether you run differently after your best nights than after your worst.
Comparing raw pace or "metres per heartbeat" would mostly measure what kind of
run you chose: easy days after good nights look "less efficient" simply
because both speed and heart rate are lower. So it fits your own line of speed
against heart rate across the runs and compares how far above or below that
line each group was: the difference in s/km at the same heart rate. It
reports each group's average heart rate, warns when they differ by more than
about 8 bpm, needs about 8 runs per group, and only calls a relationship
meaningful from a correlation of 0.3. It's still correlation, not proof.

## How does my menstrual cycle affect my sleep, recovery or training?

Ask, for example:

- _"How does my cycle affect my HRV and resting heart rate?"_
- _"Do I sleep worse before my period?"_
- _"Does my running change across my cycle?"_

`analyze_cycle_impact` answers in one call. It finds each cycle from Garmin's
cycle tracking and puts each day in a phase: menstrual, follicular, ovulatory
(Garmin's fertile window, or an estimate when Garmin gives none) or luteal.
Then for each factor you ask about (HRV, resting HR, sleep, stress, Body
Battery, activities, or pace at the same heart rate) it returns:

- the mean, median and number of days in each phase, and how far each is from
  your own overall average;
- **consistency**: in how many cycles the luteal phase was higher or lower than
  the follicular phase, e.g. _"HRV lower in luteal in 5 of 6 cycles"_. This is
  what separates a real pattern from noise;
- a **confidence** level, and notes on anything that weakens the answer
  (estimated ovulation, irregular cycles, an unfinished current cycle).

It needs cycle tracking turned on in Garmin Connect, and **at least 3 complete
cycles** to say anything with confidence. 6 or more is better, so it looks at
the last 180 days by default (up to a year). With fewer than 3 cycles the
confidence is low and the tool says so. A flat pattern is normal, for example
on hormonal contraception. The tool describes patterns in your own data and
makes no medical claims.

Like every tool here it's read-only. Your cycle data is read from Garmin
when you ask and goes nowhere except the answer. The server never logs it and
stores nothing new; the only caching is the usual cache of past days'
Garmin responses (see [Security model](../SECURITY.md#security-model)).
