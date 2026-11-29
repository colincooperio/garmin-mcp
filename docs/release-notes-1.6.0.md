**Cloud:** no new settings or secrets. Run `npm run update` to deploy.

## New
- **Menstrual cycle and how it affects you (beta).** Ask "how does my cycle affect my sleep / HRV / resting HR / stress / energy / training?". `analyze_cycle_impact` finds each cycle from Garmin's cycle tracking, puts each day in a phase (menstrual, follicular, ovulatory, luteal), and compares each factor by phase with your own average. It also says in how many cycles the pattern held, e.g. "HRV lower in luteal in 5 of 6 cycles", and gives a confidence level. It needs cycle tracking on in Garmin Connect and at least 3 complete cycles, and makes no medical claims. There's a new _How does my cycle affect me?_ prompt too. It's beta because it hasn't yet been checked against a real account with cycle tracking on: if the results look wrong for you, please [open an issue](https://github.com/colincooperio/garmin-mcp/issues).
- **Request budget for cycle analysis.** Each call makes at most 45 Garmin requests, which keeps it under Cloudflare's free-plan limit. The default 180 days fits. A longer range with many factors is shortened from the oldest end, never the newest, and a note says which dates were analysed. The call always answers rather than stopping partway.

## Improved
- **More example questions in the README**, for strength training and cycle analysis.

## Fixed
- **No more DEP0190 warning from `npm run setup` and `npm run update` on Windows with Node 24.** npm and npx now run without a shell, and git always did, so arguments are passed exactly as given.

**Full Changelog**: https://github.com/colincooperio/garmin-mcp/compare/v1.5.0...v1.6.0
