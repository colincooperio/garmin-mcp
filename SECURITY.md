# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's private
vulnerability reporting: open the repo's **Security** tab and choose
**Report a vulnerability**, or go straight to
[security/advisories/new](https://github.com/colincooperio/garmin-mcp/security/advisories/new).
Don't open a public issue.

Include what you found, how to reproduce it and what an attacker could do with
it. I aim to reply within a few days.

## Supported versions

Only the latest release gets security fixes.

## Scope

In scope:

- the local stdio server (npm package and Claude Desktop extension);
- the Cloudflare Worker;
- the cloud OAuth flow: GitHub sign-in, the allowed-user check and MCP tokens;
- how the Garmin API key and bearer tokens are stored, cached and handled.

Out of scope:

- Garmin's own API and services. Report those to Garmin.
- Problems that need someone to already control your computer, your AI app's
  config or your Cloudflare account.

The [security model](#security-model) below describes how it's meant to work.

## Security model

### Both

- **Read-only, fixed paths.** Every tool calls a fixed Garmin path with GET.
  There's no tool that writes to Garmin or fetches an arbitrary URL.
- **Your data's path.** Garmin → your computer or your Worker → your AI app. It
  ends up in whichever chats you use the tools in, under that provider's data
  policies. In activity results, full detail still leaves out your name,
  profile picture links and device serial numbers.
- **Update check and usage counting.** Apart from Garmin, the only network
  requests are small file downloads from this project's GitHub releases:
  - Once a day, a small version file, so your AI app can tell you (once) when
    there's a new version.
  - Once a day, once a week, once a month, and once when it first runs,
    another small file. GitHub counts how many times each file is downloaded,
    which is how I count how many people use garmin-mcp. (The daily version
    file isn't counted as users: every version since 1.4.0 fetches it, and so
    can anyone else, since it's public.)

  Nothing about you or your Garmin data is sent: no key, no account, no ID,
  just plain downloads, so GitHub sees the IP address they come from (your
  computer's, or Cloudflare's for the cloud version). They happen in the
  background and never slow a tool call. To record which ones have been done,
  a few tiny files are kept in a `state` folder inside the cache folder (see
  below; in the cloud, a few keys in KV).

  To turn it all off: in the Claude Desktop extension, untick "Check for
  updates" in its settings. Everywhere else, set
  `GARMIN_MCP_NO_UPDATE_CHECK=1`: locally in the same `env` block as
  `GARMIN_API_KEY`; in the cloud as a var in `wrangler.jsonc` (it's there,
  commented out), then redeploy.

### Local

- **No network listener.** The server talks over stdin and stdout to the app
  that started it, and nothing else can connect. That's why there's no
  sign-in. Never wrap it in an HTTP proxy or expose it on a network; use the
  cloud version for remote access.
- **Garmin credentials.** The key lives in your AI app's MCP config on your
  computer. The bearer token is held in memory only and gone when the process
  exits; neither the key nor the token is ever written to disk.
- **Cache on disk.** Derived data (cached past-date responses such as daily
  summaries, and activity analyses: split and lap tables, never the FIT file or
  GPS positions) is cached so it survives restarts, in a folder only your user
  can read: `~/.cache/garmin-mcp` on macOS and Linux (or
  `$XDG_CACHE_HOME/garmin-mcp`), `%LOCALAPPDATA%\garmin-mcp\cache` on
  Windows. It's capped at 200 MB, oldest first out. To clear it, delete that
  folder. To use a different folder, set `GARMIN_MCP_CACHE_DIR`; to keep
  your Garmin data in memory only, set `GARMIN_MCP_NO_CACHE=1` (both go in the
  same `env` block as `GARMIN_API_KEY`). The update check's tiny `state`
  folder is still kept then, unless the update check is off too.

### Cloud

- **Only you can get a token.** After GitHub sign-in, the callback compares
  GitHub's numeric user ID with `ALLOWED_GITHUB_USER_ID`. Anyone else gets a
  403 before an MCP token exists. Every `/mcp` request re-checks the ID, so
  changing it revokes existing sessions.
- **Fails closed.** An unset, `"0"` or non-numeric allowed ID lets nobody in.
- **Minimal GitHub access.** The GitHub token is requested with no scopes,
  used once to read your user ID, and discarded.
- **Standard OAuth.** OAuth 2.1 with PKCE (S256), CSRF-protected consent, and
  tokens bound to the `/mcp` resource, via `@cloudflare/workers-oauth-provider`.
- **Garmin credentials.** The key lives only in Cloudflare secrets. The 24-hour
  bearer token is cached in KV under a hash of the key, never the key itself.
  Cached past-date responses live in the same KV namespace, in your Cloudflare
  account only, and expire after 7 days. Activity analyses (split and lap
  tables, never the FIT file or GPS positions) are kept there indefinitely,
  since an activity's file never changes.
- **No private addresses.** `global_fetch_strictly_public` blocks the Worker
  from fetching private addresses.
