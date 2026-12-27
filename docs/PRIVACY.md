# Capture privacy

**Live activity is never saved.** X-RAY keeps what the live view sees in memory, and it is gone when you close X-RAY. A paired phone receives it, and an export is written only when you save one. X-RAY stores only files you import, and still has recordings made by alpha.11 or older until they expire or you delete them. Where this page says that events are stored, it means those.

## What enters a capture

X-RAY is local-first. Depending on the enabled source, events can include times, device and session identifiers, provider and model, process identity and parentage, CPU and memory samples, project and file paths, change counts, TCP endpoints, tool status, duration, exit codes and evidence confidence. Unknown or inferred attribution is possible.

The [provider mappings](../packages/engine/src/adapters.ts) can retain command snippets, grep patterns, search queries, URL paths, error messages, task descriptions and plan text. These can disclose private information even after filtering. The Claude hook forwards raw input over authenticated loopback for mapping. Prompt submission records character count. The Codex wrapper can echo raw JSON to the caller when requested.

## What the built-in sources omit

**Web references.** When an agent reports web activity, X-RAY stores the search query, up to 10 result titles and addresses per search, pages opened, and the question the agent asked a page (up to 300 characters). Codex also reports a short excerpt per result, of which X-RAY keeps up to 200 characters; those events are marked `content_retained: true`. Query strings in addresses are dropped and known secret patterns are redacted. Page text is never stored. Queries and questions can reveal what you are working on, so check them before sharing an export.

Connection owners come from a table inside the app. X-RAY never looks an address up online.

**Browser extension.** Off until enabled and paired. Watched tabs include links they open in new tabs, including scripted popups. Watched groups include tabs you add yourself. It sends the address up to the `?`, the title, and optional search words. Titles and searches with an email address, a long number or a key-like value are dropped. It does not read page content, forms or cookies and is disabled in private windows. Both ends filter known sensitive sites and address patterns. Paths, hostnames and searches can still contain secrets. Use only dedicated tabs on a trusted computer. The local HTTP listener cannot prove its identity to the extension. Another program occupying its port could receive the pairing code, bearer token or visits. Disconnect in the extension and remove the pairing in X-RAY to end access on both sides.

**The helper for programs.** X-RAY lists running programs and connections of AI apps for the live map and for pausing or stopping a build. It stays in memory. The page Whole PC, which showed every program and service, was removed in alpha.15.

**Usage.** X-RAY reads the log files that Claude Code and Codex keep in your user folder and takes only token counts, model names, times and limits. No text, paths or account details are kept. The address that Claude Code says it is signed in with stands beside its name on your screen; X-RAY neither stores it nor sends it to your phone or anywhere else. While the Usage or Build page is open, or a build may switch its lead by itself, X-RAY also asks the apps once a minute what is left: `claude -p "/usage"`, which asks Anthropic, and `agy usage`, which asks Google. Both use your own sign-in and no tokens.

**Profiles.** To find a second sign-in of Claude Code or Codex, X-RAY looks for folders such as `~/.claude-work`, and in small scripts on your PATH and the settings of your shell for a line that names such a folder. It never runs those scripts and never opens a file with a sign-in: it only checks that one is there. Names and folders are kept in `ai-profiles.json` in X-RAY's data folder. Each profile is asked for its limits like the first one, about once a minute.

**Build.** The lead and its workers are the command-line apps you already have, with your own sign-in. What you type goes to them and so to their providers, as it does when you use them directly. X-RAY keeps the goals and tasks in a `.xray` folder in the project, which ignores itself in Git. Terminal text is kept in memory only, except for a hand-over: the end of the old lead's terminal (up to 20,000 characters) is then written to `.xray/last-terminal.txt` for the next AI, and so reaches that AI's provider. Keys that X-RAY recognises are blanked out first, but it can miss some. Starting a new build removes the file.

**Connectors.** X-RAY reads small project files (the Git address, `.vercel`, the Wrangler file, the `supabase` folder; never `.env`) to see which service a project uses, and asks each service who is signed in when you open the page. Tokens you paste are encrypted by Windows or the Mac's keychain and never shown again. GitHub accounts come from GitHub's own command-line tool, whose active account is not changed. An account reaches a build only when you tick "May push and deploy": its token is then in the environment of that terminal, where the AI and the programs it runs can read it.

**OpenDive.** While it works, pictures of your screen go to the AI you chose, also while you use the mouse yourself. It works until the task is done or you stop it, and a task such as "watch this" has no end of its own. The microphone stays open until you close the island. With OpenCode, the record of the conversation is deleted from OpenCode when it ends; if X-RAY is closed by force, it can stay there. While you speak, one picture and the words so far may already go there, so that it can start sooner; nothing is carried out before you have finished. When you choose another AI, it gets what was said and done before, until you close X-RAY or press Forget this conversation. Your voice is written down on this computer, except with a live voice model. The speech models are downloaded once from Hugging Face. Which languages it listens for follows from the region Windows is set to; the AI is told that region and these languages, so that it gets names right.

**What a project remembers.** The accounts you chose, the settings of the last build and what you agreed to are kept in X-RAY's own folder, not in the project, and not what you asked for.

**Browser for builds.** Hutch is a separate project. X-RAY installs one fixed version when you ask, into its own folder, from GitHub and PyPI. It drives your Chrome with a profile of its own, which keeps the sign-ins you make there. What the AI reads on pages goes to its provider.

**Earlier sessions.** To show what an AI already did in a folder you chose, X-RAY reads the session records of Claude Code, Codex, Antigravity and Gemini CLI in your user folder. The list shows titles, times and counts, and nothing is stored. Only when you pick sessions for a build and agree, their requests, answers, task lists and file names are written to `.xray/earlier.md` in the project, where the AIs you chose for the build, and their providers, can read them. Thinking that those apps stored is skipped, and recognised keys are blanked out.

**Phone over the internet.** Off until you switch on "Away from home". Your computer and phone then meet in a room with a random, unguessable name on a relay (a Supabase Realtime project run for X-RAY). Every message is encrypted on one device for the other with the keys exchanged while pairing. The relay can see that messages pass, when, how large, and the internet addresses of both sides. It cannot read them and is not set up to store them. The phone page itself is served from X-RAY's website. On your own Wi-Fi without this option, your computer hands out the page over plain HTTP, so use it only on a network you trust.

**Builds on the phone.** A paired phone gets the name of each project folder, goals, tasks, what is happening and how much of each limit is used. It never gets terminal text, notes or accounts. Paths and mail addresses inside goals, tasks and names are blanked out where X-RAY recognises them; it can miss an unusual one, such as a folder with a space in its name outside the usual places. Control is off until you allow it for a phone, and so is starting builds, which is asked separately: such a phone can then build in every project you watch, and your computer does not ask again. See [REMOTE.md](REMOTE.md#phone-control).

**Bots and files on the phone.** Off until you allow "May use my bots" for a phone. Such a phone receives your chats with the bots, the names of files in them, and what a bot asks to do, including the command. It can write to the bots, answer them, allow single steps, make and change bots, and switch or run what is planned. It can also list and read text files of the projects X-RAY knows, up to 100 KB each. `.env` files, keys, databases and the folders `.git`, `node_modules` and `dist` are left out, and recognised keys are blanked out. Questions that ask for a password or key can only be answered on the computer. All of this travels in the same end-to-end encrypted connection and is not kept on the phone. Taking the right away works at once.

**OpenDive on the phone.** A phone with this permission can tell OpenDive what to do, which means it can use your computer. While its OpenDive page is open it gets what OpenDive does and pictures of your screen, all in the same encrypted connection. Pictures and what you say are only kept in memory, and dropped when the phone leaves the page. Your voice is written down on your computer, not by a service. The OpenDive page of the phone cannot press Confirm and cannot switch on "Do everything without asking"; the remote desktop, which has its own permission, works like a mouse at your computer.

**AI apps and services.** The plus button starts the own commands of the AI apps in a terminal: installing, signing in, or adding a key. X-RAY neither reads nor stores those keys. To show what is newest it asks the npm registry for version numbers. While nothing is being built it runs the update command of each app; you can switch that off in Add AI. Usage of OpenCode comes from its own `stats` command.

**Bots on the live map.** While a bot works, X-RAY shows the names of its tools, the files it read or changed, its searches, and the addresses of pages without what follows a question mark. What was said, written or answered is not part of it, and nothing of it is stored.

**No account service.** X-RAY has no accounts and does not use those of OpenBot, on which its bots are based. A sign-in that an older version saved stays unused on your computer.

**Updates.** Every few hours X-RAY asks GitHub for the newest version number. You can switch that off in Settings. An update is downloaded only when you press the button, and installed only if it carries X-RAY's own signature.

**On-demand diffs.** Clicking **View diff** on a file makes the desktop app read that file's Git diff (or the whole file, if untracked) from an authorized folder. Sensitive paths are refused, files are capped at 512 KB, and known secret patterns are redacted. The result is shown in memory and is never stored, logged, exported or sent to a paired phone. Redaction is pattern-based, so an unusual secret can still appear on screen.

The Windows collector never records file contents, network payloads, environment values or command lines. The provider mappings omit raw prompt bodies, transcripts and full tool output from stored events. They can process content transiently, for example to count edited lines. A command argument or plan may repeat sensitive text. Treat imported events as untrusted.

## Scope and redaction

The engine checks configured roots for file activity and rename origins and can exclude providers. This is a persistence boundary. A standalone collector can already have emitted machine names, addresses or paths. Use trusted roots because lexical checks cannot resolve every link or junction.

See [SECRET_PATTERNS, SENSITIVE_PATH and redactEvent](../packages/schema/src/index.ts). String rules mask sk-prefixed credentials, GitHub tokens, AWS access IDs, Slack tokens, JWTs, bearer values, selected command flags, environment assignments, query parameters and URL credentials. Runtime rules differ from the Git scanner.

The schema filters resource IDs, display strings, operation details and rename origins. Details are capped at 512 characters. Sensitive file and directory paths such as .env variants, SSH and cloud credential directories, private key files and browser cookie stores receive hashed identifiers and a generic label. Their operation detail is removed. Sensitive rename origins are hashed too. Pattern matching can miss secrets and leaves other identifiers visible.

## Retention and sharing

[applyRetention](../packages/engine/src/store.ts) defaults to **7 days / 500 MB** when called. It removes expired events by occurrence time and estimates size from stored JSON lengths using a 500 × 1024² threshold. This is neither a strict disk limit nor a scheduled purge in this checkout. Manage exported files and backups separately.

[Exports](../packages/engine/src/export.ts) reapply detail redaction. Standard exports can retain names and paths. Public-demo mode replaces device, session, process, project and host identifiers, hashes file names while retaining extensions, drops detail and strips links except image names. Timestamps, tool names, evidence text and event IDs can remain. Inspect before sharing. Use only synthetic data for contributions.

## Remote access

The [remote link threat model](REMOTE.md#threat-model) assumes trusted endpoints and a private pairing display. Compare both displays in person and approve only known phones. Restrict the listener to a private LAN. Authenticated encryption protects application traffic while IPs, timing and message sizes remain observable. Static keys lack forward secrecy. Every approved phone can copy the published stream. Revocation stops future access and leaves prior copies intact. A phone gets no terminal and no file browsing unless you allow it the bots, which can run commands for it.

## Remote desktop

Remote desktop requires permission for each phone. It starts off. X-RAY asks on the computer for each session by default. Turning off **Ask me each time** lets any phone with that permission connect without another prompt. A phone can save what it sees, type, paste text, use the mouse and act in your open accounts. This includes anything visible on screen even if the build feed hides it.

The encrypted phone link carries viewer files and signalling. The desktop keeps the viewer grant and cookie local. WebRTC carries the screen and input. Stop the session from **Phone** and remove permission to prevent reconnection. For WebRTC outside private mode, Cloudflare and Google STUN servers can see the connecting IP address. No TURN server is configured for desktop sessions.

## Social and mail

Accounts opens a separate window in the selected bots' persistent browser. Bots shown together share the same browser storage and permission switches. Every site is on until you switch it off, because bots could always open websites. Bots are told to post, send, follow, buy or change something only when you ask for it. Switching a site off keeps bots from opening it in the built-in browser and keeps the sign-in; tabs that you open yourself still work. It does not revoke access in other browsers or tools.

Chromium keeps the session. To say whether you are signed in, X-RAY looks at the names and domains of cookies and drops their values at once. It never keeps or sends cookie values, messages, passwords or codes. A cookie is a hint, not proof of a working session. Some sites use other storage or a shared login. Sign out clears local site data and can affect related services. It does not revoke sessions on other devices.

X-RAY saves site names, HTTPS home addresses and permissions locally by browser profile. The list_accounts tool reports only allowed names, starting addresses and sign-in states. A bot using the browser for your request can see the page. Ask it to read only what it needs.

With My own Chrome, Claude in Chrome sees the setup page and the new token. Claude uses the site's copy button. X-RAY checks the clipboard and uses the existing connector vault. Passwords, codes and CAPTCHAs are yours to handle.
