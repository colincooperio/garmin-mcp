# Running in the cloud

[← Back to the README](../README.md)

```
MCP client ──OAuth──▶ Worker (/mcp) ──Bearer JWT──▶ Garmin Personal API
                         │
                         └─ /authorize ──▶ GitHub sign-in ──▶ allowed user ID? ──▶ token
```

Each person deploys their own copy to their own Cloudflare account. It's
locked to a single GitHub account, so your Garmin data is only ever reachable
by you.

## What you need

- A Garmin Connect account and a Garmin device
- A Cloudflare account (free plan)
- A GitHub account
- Node 22 or newer
- About 10 minutes

## Quick setup

```sh
git clone https://github.com/colincooperio/garmin-mcp.git
cd garmin-mcp
npm install
npm run setup
```

`npm run setup` walks you through the rest and does most of it itself. It
logs you in to Cloudflare in your browser, asks what to call the Worker
(`garmin-cloud-mcp` unless you choose otherwise; it's part of the URL, and it
warns you if your account already has a Worker by that name), creates the
storage the server needs, locks it to your GitHub account, stores your secrets in Cloudflare and
deploys. Along the way you do two things in your browser:

1. **Create a GitHub OAuth app**, which is how sign-in works. The script
   prints a link to GitHub's form and the exact Homepage and callback URLs to
   paste into it, then asks for the client ID and secret.
2. **Create a Garmin Personal API key** (see
   [below](local.md#create-a-garmin-personal-api-key)) and paste it in.

What you type for secrets isn't shown on screen. It goes straight to
Cloudflare and is never written to disk. If a step fails, the script says
which one and how to fix it. Run `npm run setup` again and it skips the steps
that are done, and asks before replacing anything.

When it's done it prints your server URL. Then
[connect your AI apps](#connect-your-ai-apps).

## Connect your AI apps

Your server URL is `https://garmin-cloud-mcp.<your-subdomain>.workers.dev/mcp`
(`npm run setup` prints it). Every app opens a GitHub sign-in the first time;
sign in and approve.

- **Claude**: Settings → Connectors → Add custom connector, and paste the URL.
  The connector follows your Claude account onto every device.
- **ChatGPT**: add it as a custom connector (MCP server) with OAuth
  authentication. Custom connectors need developer mode and depend on your
  plan; see OpenAI's help pages for the current steps.
- **Claude Code**: `claude mcp add --transport http garmin <url>`, then run
  `/mcp` to sign in.
- **Cursor, VS Code and other MCP apps**: add a remote (HTTP) MCP server
  with the URL. Apps that support MCP OAuth handle the sign-in themselves.

Try _"Am I ready to train today?"_. In apps that show MCP prompts, such as
Claude's connector menu, you can also pick a ready-made prompt.

<details>
<summary><b>Setting it up by hand instead</b></summary>

Run all commands from the repo folder.

### 1. Install and log in to Cloudflare

```sh
git clone https://github.com/colincooperio/garmin-mcp.git
cd garmin-mcp
npm install
npx wrangler login
cp wrangler.example.jsonc wrangler.jsonc
```

`wrangler.jsonc` is git-ignored, so your settings never get committed.

### 2. Create the KV namespace

```sh
npx wrangler kv namespace create garmin-cloud-mcp-OAUTH_KV
```

Paste the `id` it prints into `wrangler.jsonc`, replacing `YOUR_KV_NAMESPACE_ID`.
The binding stays `OAUTH_KV`; the title just names the namespace after the
Worker, so it can't clash with another deployment's in the same account.

### 3. Lock it to your GitHub account

Open `https://api.github.com/users/<your-github-username>` and copy the numeric
`id`. Put it in `wrangler.jsonc` as `ALLOWED_GITHUB_USER_ID`.

It uses the numeric ID rather than your username because usernames can be
changed and then claimed by someone else.

### 4. Work out your Worker's URL

It will be `https://garmin-cloud-mcp.<your-subdomain>.workers.dev`. Your
`workers.dev` subdomain is on the Workers & Pages overview in the Cloudflare
dashboard. The server works its URL out by itself, so there's nothing to set;
you need it for the next step. (Serving it on a custom domain as well? Set
`MCP_RESOURCE` in `wrangler.jsonc` to the URL clients should use, with `/mcp`
on the end.)

### 5. Create a GitHub OAuth app

Go to GitHub → Settings → Developer settings → OAuth Apps → New OAuth App and
fill in:

- **Homepage URL:** `https://garmin-cloud-mcp.<your-subdomain>.workers.dev`
- **Authorization callback URL:** `https://garmin-cloud-mcp.<your-subdomain>.workers.dev/callback`

Then generate a client secret.

### 6. Create a Garmin Personal API key

See [Create a Garmin Personal API key](local.md#create-a-garmin-personal-api-key).

### 7. Store the secrets

Each command prompts you to paste the value.

```sh
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
npx wrangler secret put COOKIE_ENCRYPTION_KEY   # paste output of: openssl rand -hex 32
npx wrangler secret put GARMIN_API_KEY
```

If wrangler asks to create the Worker first, say yes.

### 8. Deploy

```sh
npm run deploy
```

This type-checks and runs the full test suite before it deploys. If anything
fails, nothing ships. The test output includes a few labelled `expected` error
lines: those come from tests that check the Worker refuses bad requests.

Then [connect your AI apps](#connect-your-ai-apps).

</details>
