# Running locally

[← Back to the README](../README.md)

Your AI app starts the server as a local process and talks to it directly.
There's no Cloudflare or GitHub setup.

All you need is a Garmin Personal API key (see
[Create a Garmin Personal API key](#create-a-garmin-personal-api-key)).

## Claude Desktop: one click

1. Download
   [garmin-mcp.mcpb](https://github.com/colincooperio/garmin-mcp/releases/latest/download/garmin-mcp.mcpb).
2. Double-click it, paste your Garmin key when asked, done.

Claude Desktop runs the extension itself, so you don't need Node or a config
file, and your key is stored in your system keychain. To turn off the update
check and usage counting, untick "Check for updates" in the extension's
settings.

Claude Desktop warns before installing it. It shows that warning for every
extension that isn't installed from Anthropic's directory, not because of
anything in this one. This extension only connects to Garmin's API (plus
small downloads from GitHub for the update check and usage counting; see
[Security model](../SECURITY.md#both)), and its source is
all in this repo. To check that your download was built from this repo by its
release workflow, and not changed since, run this with the
[GitHub CLI](https://cli.github.com):

```sh
gh attestation verify garmin-mcp.mcpb --repo colincooperio/garmin-mcp
```

## Claude Code, Cursor, VS Code and other apps

These need Node 22 or newer. There's nothing to install separately: your app
runs the [`garmin-mcp`](https://www.npmjs.com/package/garmin-mcp) package with
`npx`.

**Claude Code:**

```sh
claude mcp add garmin --env GARMIN_API_KEY=<your key> -- npx -y garmin-mcp@latest
```

**Cursor, VS Code and other apps** (or Claude Desktop, if you'd rather not
use the extension): add this to the app's MCP config:

```json
{
	"mcpServers": {
		"garmin": {
			"command": "npx",
			"args": ["-y", "garmin-mcp@latest"],
			"env": {
				"GARMIN_API_KEY": "<your key>"
			}
		}
	}
}
```

VS Code's `mcp.json` uses `"servers"` instead of `"mcpServers"`.

## Codex

For the Codex CLI and Codex in the ChatGPT desktop app, which share one
config. Add this to `~/.codex/config.toml` (needs Node 22 or newer):

```toml
[mcp_servers.garmin]
command = "npx"
args = ["-y", "garmin-mcp@latest"]
env = { GARMIN_API_KEY = "<your key>" }
```

## Gemini CLI

Add this under `"mcpServers"` in `~/.gemini/settings.json` (needs Node 22 or
newer):

```json
"garmin": {
	"command": "npx",
	"args": ["-y", "garmin-mcp@latest"],
	"env": { "GARMIN_API_KEY": "<your key>" }
}
```

Restart the app, then try _"Am I ready to train today?"_.

## Create a Garmin Personal API key

Go to [Garmin Connect → Personal API Token](https://connect.garmin.com/app/settings/personalApiToken)
→ Create Key. Pick 1 year and copy the key; Garmin shows it only once.
