<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/logo-512.png" width="128" alt="Garmin MCP">
</p>

<h1 align="center">Garmin MCP</h1>

<p align="center">
  <b>Your watch has the data. Now you can just ask.</b><br>
  Connect Garmin to Claude, ChatGPT and other AI assistants, and get straight answers<br>
  about your training, sleep and recovery.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/garmin-mcp"><img src="https://img.shields.io/npm/v/garmin-mcp.svg" alt="npm"></a>
  <a href="https://github.com/colincooperio/garmin-mcp/actions/workflows/ci.yml"><img src="https://github.com/colincooperio/garmin-mcp/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
  <a href="https://glama.ai/mcp/servers/colincooperio/garmin-mcp"><img src="https://glama.ai/mcp/servers/colincooperio/garmin-mcp/badges/score.svg" alt="Glama score"></a>
</p>

<p align="center">
  <a href="#get-started"><b>Get started</b></a> ·
  <a href="#what-you-can-ask"><b>What you can ask</b></a> ·
  <a href="#private-by-design"><b>Privacy</b></a> ·
  <a href="#docs"><b>Docs</b></a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/ready-to-train.gif" width="720" alt="A chat with Claude. Question: Am I ready to train hard today? Answer: Yes, today's a good day to go hard, with sleep, HRV, resting heart rate and training load to back it up.">
</p>

Your Garmin records years of sleep, recovery and training, then leaves you to
make sense of the charts. Garmin MCP lets your AI assistant read that data and
tell you what it means.

- **Answers, not more charts.** Ask in plain English, or any other language.
- **No password.** It uses Garmin's official API, with a key you can revoke at any time.
- **Read-only.** It can't change anything in your Garmin account.
- **Any sport Garmin tracks.** Running, cycling, swimming, strength and the rest.
- **Free and open source.** It works with the AI subscription you already have.

## What you can ask

### What could I run a 10k in?

It finds your fastest efforts and estimates your race times from them.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/race-estimate.gif" width="720" alt="A chat with Claude. Question: What could I run a 10k in? Answer: About 46:55, going by your recent 5k.">
</p>

### Does a bad night's sleep slow my running?

It looks for what affects you personally, and says so when there isn't enough
data to be sure.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/sleep-and-running.gif" width="720" alt="A chat with Claude. Question: Does a bad night's sleep slow my running? Answer: A little, yes. At the same heart rate, you run slower after your worst nights than after your best.">
</p>

<p align="center"><sub>Simulated chats, with sample data.</sub></p>

### And plenty more

| | |
| --- | --- |
| **Recovery** | _"How have my resting heart rate and HRV changed since May?"_<br>_"Which day of the week do I sleep worst?"_ |
| **Training** | _"Am I building up too fast?"_<br>_"How much did I train each month this year, by sport?"_ |
| **Running** | _"Give me my km splits for Sunday's race. Did I negative split?"_<br>_"What are my 5k and 10k PBs this year?"_ |
| **Cycling** | _"What was my best 20-minute power on Sunday's ride?"_ |
| **Strength** | _"Is my bench press going up?"_ |
| **Menstrual cycle** | _"How does my cycle affect my sleep and HRV?"_ |

See [everything it can do](docs/tools.md).

## Get started

**1. Get your Garmin key.** Go to
[Garmin Connect → Personal API Token](https://connect.garmin.com/app/settings/personalApiToken),
choose Create Key, pick 1 year and copy it. Garmin shows it only once.

**2. Connect your AI app.**

| You use | What to do | Takes |
| --- | --- | --- |
| **Claude Desktop** | [Download the extension](https://github.com/colincooperio/garmin-mcp/releases/latest/download/garmin-mcp.mcpb), double-click it and paste your key | About 1 minute |
| **Claude Code** | Run the command below | About 1 minute |
| **Cursor, VS Code, Codex or Gemini CLI** | [Add a few lines to its settings](docs/local.md) | About 1 minute |
| **ChatGPT, Claude on the web, or your phone** | [Set up your own cloud copy](docs/cloud.md), free on Cloudflare | About 10 minutes |

```sh
claude mcp add garmin --env GARMIN_API_KEY=<your key> -- npx -y garmin-mcp@latest
```

Everything except the Claude Desktop extension needs
[Node](https://nodejs.org) 22 or newer.

**3. Ask it something.** Try _"Am I ready to train today?"_

Not sure which to pick? See [Local or cloud?](docs/local-or-cloud.md)

## On your phone, straight after a workout

With the cloud version, it works wherever your AI app does. Here it is
answering a real question in Claude on a phone:

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/demo.gif" width="300" alt="Claude on a phone answering 'how quickly could I run a 10k in April?' from Garmin running data">
</p>

## Private by design

- **No middleman.** Your data goes from Garmin to your computer, or to your own
  Cloudflare account, then to your AI app. No other service stores it.
- **Only you have access.** The local version can't be reached from the network.
  The cloud version is locked to your GitHub account.
- **No tracking of you.** The only other requests are small downloads from GitHub,
  to check for updates and count installs. They send nothing about you or your
  data, and you can turn them off.

What your AI app does with your chats is up to its own data policy. The full
detail is in the [security model](SECURITY.md#security-model).

## Good to know

It covers what Garmin's official API provides, so there are no golf scorecards,
training plans or Garmin Training Status, and it can't log workouts for you.
See [known limits](docs/limits.md).

## Docs

| | |
| --- | --- |
| [Local or cloud?](docs/local-or-cloud.md) | Which version suits you |
| [Running locally](docs/local.md) | Claude Desktop, Claude Code, Cursor, VS Code, Codex and Gemini CLI |
| [Running in the cloud](docs/cloud.md) | ChatGPT, Claude on the web, and phones |
| [Tools](docs/tools.md) | All 15 tools, and how the analysis works |
| [Looking after it](docs/maintenance.md) | Updates, changing your key, logs and switching it off |
| [Why this one](docs/comparison.md) | How it compares with other Garmin MCP servers |
| [Known limits](docs/limits.md) | What it can't do |
| [Security](SECURITY.md) | How your data is protected, and how to report a problem |
| [Contributing](CONTRIBUTING.md) | Reporting issues, running the tests and releasing |

## Contributing

Ideas, bug reports and pull requests are welcome. If there's a question you wish
you could ask, [open an issue](https://github.com/colincooperio/garmin-mcp/issues/new/choose).
If you find it useful, a star helps other people find it.

## Credits

Built by [Colin Cooper](https://www.colincooper.io). [MIT licence](LICENSE).

The cloud sign-in is adapted from Cloudflare's
[remote-mcp-github-oauth](https://github.com/cloudflare/ai/tree/main/demos/remote-mcp-github-oauth)
demo. `src/workers-oauth-utils.ts` is vendored from it under its MIT licence.

<sub>Not affiliated with or endorsed by Garmin. "Garmin" and "Garmin Connect" are trademarks of Garmin Ltd. or its subsidiaries.</sub>
