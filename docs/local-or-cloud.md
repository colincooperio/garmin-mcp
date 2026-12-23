# Local or cloud?

[← Back to the README](../README.md)

|                                                         | Local | Cloud |
| ------------------------------------------------------- | :---: | :---: |
| Claude Desktop (one-click install), Claude Code         |  ✅   |  ✅   |
| Codex (CLI, and in the ChatGPT desktop app)             |  ✅   |  ✅   |
| Gemini CLI, Cursor, VS Code                             |  ✅   |  ✅   |
| The ChatGPT app: web, desktop chat and phone            |       |  ✅   |
| Claude on the web                                       |       |  ✅   |
| AI apps on your phone or tablet                         |       |  ✅   |
| Works when your computer is off                         |       |  ✅   |
| Set up in about 1 minute                                |  ✅   |       |
| No Cloudflare or GitHub account needed                  |  ✅   |       |
| Garmin key stored only on your computer                 |  ✅   |       |
| Nothing listening on the network                        |  ✅   |       |
| Free to run                                             |  ✅   |  ✅   |
| All 15 tools and 7 prompts                              |  ✅   |  ✅   |

## Still deciding?

<details>
<summary><b>I use Claude Desktop or Claude Code on one computer</b></summary>

Go local. You get everything, in about a minute. In Claude Desktop it's a
single download: no Node, no config file.

</details>
<details>
<summary><b>I want to ask from my phone, say right after a workout</b></summary>

Go cloud. Phone apps can't start a local process, so they need a server they
can reach over the internet.

</details>
<details>
<summary><b>I use ChatGPT</b></summary>

Go cloud. The ChatGPT app itself (web, desktop chat and phone) connects to
remote MCP servers only. Codex is the exception: the Codex CLI, and Codex in
the ChatGPT desktop app, can run it locally.

</details>
<details>
<summary><b>I use more than one computer</b></summary>

Go cloud. Local means installing it on each computer; cloud means setting it up
once and adding the URL to each app.

</details>
<details>
<summary><b>I'm not sure yet</b></summary>

Start local. If you later want it on your phone, set up cloud. There's nothing
to migrate, because your data stays in Garmin.

</details>
<details>
<summary><b>Can I run both?</b></summary>

Yes. They can share a Garmin key.

</details>
<details>
<summary><b>Which is more secure?</b></summary>

Both are locked down, in different ways. Local has no sign-in because there's
nothing to sign in to: only the app that started it can talk to it, and your
key sits in that app's config on your computer. Cloud is reachable from the
internet, so it's locked to your GitHub account, and your key sits in
Cloudflare secrets. See [Security model](../SECURITY.md#security-model).

</details>
<details>
<summary><b>How comfortable with a terminal do I need to be?</b></summary>

Local: you paste one command or one config snippet. Cloud: four commands
(`git clone`, `cd`, `npm install`, `npm run setup`), then the setup script asks
you questions and does the rest. You fill in one form on GitHub and create a
key in Garmin Connect along the way.

</details>
