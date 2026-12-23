# Looking after it

[← Back to the README](../README.md)

**Rotating the Garmin key.** Garmin emails you before the key expires. Create a
new key, then:

- Local: replace `GARMIN_API_KEY` in your AI app's MCP config and restart the
  app. For Claude Code, run `claude mcp remove garmin` and add it again. For
  the Claude Desktop extension, paste the new key into the extension's
  settings in Claude Desktop.
- Cloud: run `npx wrangler secret put GARMIN_API_KEY` (or rerun
  `npm run setup` and say yes when it asks to replace the Garmin key). It
  takes effect immediately, and cached data is tied to the key that fetched
  it.

Then delete the old key in Garmin Connect.

**Updating.** When a new version is out, your AI app mentions it once, with
how to update your kind of install (see the update check in
[Security model](../SECURITY.md#both)).

- Claude Desktop extension: download the new
  [garmin-mcp.mcpb](https://github.com/colincooperio/garmin-mcp/releases/latest/download/garmin-mcp.mcpb)
  from the latest release and double-click it.
- Local with `npx`: just restart your AI app. With `garmin-mcp@latest` in
  your config, `npx` fetches the newest version each time the app starts the
  server. (A config with plain `garmin-mcp` keeps reusing the copy `npx`
  already has: change it to `garmin-mcp@latest`.) To stay on a fixed version,
  use `garmin-mcp@x.y.z` instead.
- Cloud: run `npm run update` in the repo folder. It pulls the latest version,
  reinstalls, lists any new settings in `wrangler.example.jsonc` that your
  `wrangler.jsonc` lacks (it never edits your file), runs the tests and
  deploys, then says which version is now deployed and which it replaced.
  If a deploy goes wrong, `npx wrangler rollback` returns to the previous
  one. Set up before 1.4.0?
  Run `git pull` and `npm install` once to get `npm run update`.
  `npm run update` also works on a fork: it pulls from
  colincooperio/garmin-mcp (added as the `upstream` remote) and never pushes.

Watch the repo (Watch → Custom → Releases) to get an email when there's a new
version.

<details>
<summary><b>Updating the cloud server by hand</b></summary>

From the repo folder: `git pull`, then `npm install` and `npm run deploy`.
Your `wrangler.jsonc` isn't touched by updates. If `wrangler.example.jsonc`
gains a new setting, copy it across.

</details>

**Logs.** Locally, the server logs to your AI app's MCP log. In the cloud, run
`npm run tail`, or use Workers → garmin-cloud-mcp → Logs in the Cloudflare
dashboard. Logs record errors and rejected logins, never your Garmin data.

**Cutting off all access at once.** Delete the Garmin key in Garmin Connect;
that stops both local and cloud. For cloud, you can also set
`ALLOWED_GITHUB_USER_ID` to `"0"` and run `npx wrangler deploy`: every
connected app is refused on its next request.

**Rolling back a bad cloud deploy.** `npx wrangler rollback`.

**A value is empty?** Some fields depend on your device. Ask again with
`detail: "full"` to see everything Garmin sent. If the field is there, the
compact answer is missing it: please [open an issue](../CONTRIBUTING.md#reporting-issues).
