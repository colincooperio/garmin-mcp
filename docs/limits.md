# Known limits

[← Back to the README](../README.md)

- **One Garmin account per cloud deployment or local install.** To share with
  family, each person sets up their own copy with their own Garmin key.
- **Personal API coverage only.** No golf, training plans, Garmin Training
  Status, Garmin's race predictor, gear, courses, badges or social. Garmin's official personal records aren't available either, but
  `get_personal_bests` computes them from your activity files.
- **Read-only.** It can't log activities, weight, hydration or food, or change
  goals, settings or workouts. The Personal API has no write access, so your
  AI app can read your Garmin data but never change it.
- **No raw activity files or GPS tracks.** `get_activity_analysis` reads the
  FIT file in the server and returns only derived tables (`get_strength_progress`
  adds the sets you logged); the file, samples and positions never reach the model. Manual entries and GPX/TCX imports have no
  FIT data, so the tool says so instead.
- **Cycling VO2 max needs rides with power and heart rate.** Garmin only
  estimates it from rides recorded with a power meter (or a smart trainer) and
  a heart-rate sensor; rides from a bike computer without power have none.
- **Rate limits exist, but Garmin publishes no numbers**, and says they may
  change. A 429 comes back as a clear tool error.
- **Personal, non-commercial use only.** How your AI app handles your data,
  including any training on it, is yours to check
  ([Garmin's FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/)).
