**One tool renamed, and a clearer error when Garmin refuses a cloud server.**

**Cloud: action needed?** No: run `npm run update`. There are no new settings or secrets.
**Claude Desktop:** install the new `.mcpb`. Your app may ask you to approve the renamed tool once.

## Changed
- **`get_wellness_day` is now `get_wellness_detail`.** The old name was one letter away from `get_wellness_days`. It takes the same inputs and returns the same data. If you have saved prompts, notes, scripts or tool permissions that use the old name, update them.

## Improved
- **A clear message when Garmin's token service fails with an empty HTTP 500.** Since 4 December 2026, people have [reported on Garmin's forum](https://forums.garmin.com/apps-software/mobile-apps-web/f/garmin-connect-web/449469/personal-api-token-endpoint-returns-http-500-empty-body-depending-on-the-client-ip-address-since-dec-4-2026) that it refuses token requests from some cloud servers this way. The error now says so: a new key won't help, so try again later or run garmin-mcp locally.

## Docs
- **A new README**, with example chats, a shorter setup and the detail moved into [docs](https://github.com/colincooperio/garmin-mcp/tree/main/docs).
- **Known limits** now cover Garmin's rate limits and its personal, non-commercial terms.

**Full Changelog**: https://github.com/colincooperio/garmin-mcp/compare/v2.0.0...v2.1.0
