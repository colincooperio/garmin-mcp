# Why this one

[← Back to the README](../README.md)

## Compared with password-based Garmin MCP servers

Most Garmin MCP servers predate the Personal API. They log in with your Garmin
email and password and call Garmin Connect's private web endpoints, running on
your own machine.

|                                             | Password-based                                | This, local                                                       | This, cloud                                                            |
| ------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Garmin access                               | Your email + password, session tokens on disk | Official Personal API key: revocable, expires (30 days to 1 year) | Same as local                                                          |
| Breaks when Garmin changes its login or MFA | Yes, regularly                                | No, it uses the documented API                                    | No                                                                     |
| Works in web and phone apps                 | No                                            | No                                                                | Yes                                                                    |
| If the credential leaks                     | Your whole Garmin account                     | Read-only health data, until you delete the key                   | Same as local, and the key sits in Cloudflare secrets, not on a laptop |

The trade-off: the Personal API covers less. It has no golf scorecards,
training plans, Garmin Training Status, Garmin's race predictor or personal
records, gear, courses or write access. (This server computes its own personal
bests and race estimates from your activity files.) The server tells the model
this up front, so it says it isn't available instead of hunting for it.

## Compared with a basic wrapper of the API

A one-tool-per-endpoint wrapper works, but it's slow and expensive in tokens:
Garmin returns 100+ fields per activity and a reading every two minutes for
heart rate. This server does the heavy lifting itself:

- **Questions answered in one call.** `get_readiness`, `summarize_wellness` and
  `summarize_activities` fetch, join and aggregate in the server. Five months of
  activities comes back as about 1,000 characters instead of about 190,000.
- **Compact by default.** Readable units, flattened rows, hourly heart rate
  instead of every reading. Every tool has `detail: "full"` for the raw data.
- **Garmin's per-call limits handled.** Some endpoints only allow 28 or 31 days
  per request. Longer ranges are split and fetched in parallel, so the model
  makes one call, not four plus a failure.
- **Named periods in your time zone.** `last_30_days`, `this_week`, `last_month`,
  `today`, `yesterday` resolve using the time zone in your Garmin profile.
- **Times in your local time, even on DST nights.** Garmin sends times as raw
  epochs, GMT strings and "local" values, and its local values are an hour out
  on the nights the clocks change. Every time comes back as your local
  `YYYY-MM-DD HH:MM`, worked out from the exact moment and your profile's time
  zone, or from your watch's time zone when you're travelling.
- **VO2 max history.** Garmin's VO2 max for running/walking and for cycling,
  back to when your watch first recorded it, with the trend by week or month
  and your fitness age. The API returns at most a year per request; the server
  splits longer ranges for you.
- **Filter by any Garmin sport.** Golf, tennis, open water swimming, or any of
  the other types in Garmin's own list, by their Garmin key. A typo gets the
  closest valid keys back (`tenis` suggests `tennis_v2`), not an empty result.
- **Partial results.** If one source fails (say HRV for a night), the rest still
  comes back with a short note, so the model doesn't retry everything.
- **Caching.** Data at least 3 days old has settled, so it's cached for 7 days,
  and activity details for a day. Activity analyses never change, so they're
  cached indefinitely (only the derived tables, never the file). Follow-up questions skip Garmin. Locally,
  the cache is kept on disk, so it survives restarts (see
  [Security model](../SECURITY.md#local)).
- **Things Garmin's API doesn't give you directly:**
  - _Any sport:_ training load (acute:chronic ratio, and its trend week by
    week), weekday patterns, side-by-side activity comparison, and time in
    heart-rate zones (for one activity, the watch's own figures with the zones
    you had then, so they match Garmin Connect).
  - _Distance sports:_ per-km/mile splits and best efforts, computed from the
    activity's FIT file in the server, so a two-hour activity comes back as a
    few KB of tables, not 7,000 samples.
  - _Cycling:_ best power from 5 s to 60 min, normalized power, and TSS from
    your FTP.
  - _Strength:_ progress per exercise, top sets and estimated 1RM.
  - _Running:_ personal bests with race time estimates, and how sleep, HRV and
    Body Battery relate to how you run.
  - _Menstrual cycle:_ how sleep, HRV, resting HR, stress, Body Battery and
    training differ by cycle phase, and whether that holds cycle after cycle.
- **Prompt templates** for apps that support MCP prompts (such as Claude's
  connector menu): _Am I ready to train today?_, _Sleep report_, _Training
  review_, _Weekly check-in_, _Compare recent sessions_, _Strength review_,
  _How does my cycle affect me?_.
