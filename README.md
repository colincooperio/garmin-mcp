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

Your Garmin records years of sleep, recovery and training, then shows
everyone the same generic charts. Garmin MCP lets your AI assistant read that data
and tell you what it means for you.

- **Answers, not generic information.** Ask in plain English, or any other language.
- **Sees the whole picture.** It links your sleep, recovery, training and cycle, across years of history.
- **Custom visuals when they help.** Your AI app can draw one for your exact question.
- **Any sport Garmin tracks.** Running, cycling, swimming, strength and the rest.
- **Use the AI you like.** Claude, ChatGPT, Gemini CLI, Cursor and more, on your computer or phone.
- **Private and read-only.** No middleman stores your data, there's no password to share, and it can't change anything in Garmin.
- **Free and open source.** It works with the AI subscription you already have.

## What you can ask

### How does a bad night's sleep affect my performance?

It looks across your sports for what affects you personally, and says so when
there isn't enough data to be sure.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/sleep-and-performance.gif" width="720" alt="A chat with Claude. Question: How does a bad night's sleep affect my performance? Answer: It hits you hardest in the gym, with running, cycling and strength compared after your worst and best nights.">
</p>

### How much faster have I got, and what could I run a 10k in now?

It goes back through your history, charts your progress, then estimates what you
could do today.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/running-progress.gif" width="720" alt="A chat with Claude. Question: How much faster have I got, and what could I run a 10k in now? Answer: You've taken 2:40 off your 5k in two years, with a line chart of the best 5k each quarter climbing from 25:10 to 22:30, and about 46:55 looks realistic for 10k.">
</p>

### Plan my runs around my calendar this week

It uses your recent training to set the right amount, and your calendar to find
the time. You need your calendar connected to your AI app too.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/week-plan.gif" width="720" alt="A chat with Claude. Request: Plan my runs around my calendar this week. Answer: Four runs, 33 km, all clear of your plans, with a week's calendar showing meetings in grey and an interval session, two easy runs and a long run in teal.">
</p>

### How does my menstrual cycle affect my sleep and recovery?

It compares each phase of your cycle and tells you how often the pattern really
holds. You need cycle tracking turned on in Garmin Connect.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/menstrual-cycle.gif" width="720" alt="A chat with Claude. Question: How does my menstrual cycle affect my sleep and recovery? Answer: You recover less well in the second half of your cycle, with HRV, resting heart rate, sleep and stress compared over six cycles.">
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
| **Menstrual cycle** | _"Does my running change across my cycle?"_ |

See [everything it can do](docs/tools.md).

## Get started

### 1. Get your Garmin API key

Go to
[Garmin Connect → Personal API Token](https://connect.garmin.com/app/settings/personalApiToken),
choose Create Key, pick 1 year and copy it. Garmin shows it only once.

### 2. Connect your AI app

#### <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/claude.png" width="28" align="top" alt=""> Claude Desktop

<a href="https://github.com/colincooperio/garmin-mcp/releases/latest/download/garmin-mcp.mcpb"><img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/add-to-claude-desktop.png" width="290" alt="Add to Claude Desktop: download the extension"></a>

Download the extension, double-click it to install, and paste in your Garmin API key. Takes about 1 minute.

#### <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/claude-code.png" width="28" align="top" alt=""> Claude Code

Copy this into your terminal, with your Garmin API key in place of `<your key>`. Takes about 1 minute.

```sh
claude mcp add garmin --env GARMIN_API_KEY=<your key> -- npx -y garmin-mcp@latest
```

#### Other apps

| You use | What to do | Takes |
| --- | --- | --- |
| <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/cursor.png" width="22" align="top" alt=""> Cursor<br><img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/vscode.png" width="22" align="top" alt=""> VS Code<br><img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/openai.png" width="22" align="top" alt=""> Codex<br><img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/gemini.png" width="22" align="top" alt=""> Gemini CLI | [Add a few lines to its settings](docs/local.md) | About 1 minute |
| <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/openai.png" width="22" align="top" alt=""> ChatGPT<br><img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/apps/claude.png" width="22" align="top" alt=""> Claude on the web or your phone | [Set up your own cloud copy](docs/cloud.md), free on Cloudflare | About 10 minutes |

Everything except the Claude Desktop extension needs
[Node](https://nodejs.org) 22 or newer.

### 3. Ask it something

Try _"Am I ready to train today?"_

Not sure which to pick? See [Local or cloud?](docs/local-or-cloud.md)

## On your phone, straight after a workout

With the cloud version, it works wherever your AI app does.

<p align="center">
  <img src="https://raw.githubusercontent.com/colincooperio/garmin-mcp/main/docs/images/phone.gif" width="720" alt="Claude on a phone. Question: Based on my running data, if I kept training, how quickly could I run a 10k race in April? Answer: Realistic April target, about 44 minutes, with the runs it's based on and what would get you there.">
</p>

<p align="center"><sub>Simulated chat, with sample data.</sub></p>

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
