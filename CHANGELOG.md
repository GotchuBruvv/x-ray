# Changelog

All notable changes to X-RAY. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning: [SemVer](https://semver.org/) pre-releases.

## [Unreleased]

## [0.1.0-alpha.40] - 2026-12-30
### Fixed
- **The model you choose for an AI stays chosen.** In Build, choosing a model for DeepInfra, Command Code or any other lead, pressing another lead and coming back showed the first model again. Each one now keeps the model you last chose for it, also after a restart. The same goes for switching the lead, the second terminal and schedules, and on the phone while the page is open.

## [0.1.0-alpha.39] - 2026-12-29
### Fixed
- **DeepInfra, Command Code and every other service you connected can lead.** After its key was added, a service was only a group inside the model list of OpenCode, so it looked as if nothing had happened. Each one now has a button of its own under "Who leads?", with its logo and the number of its models, and starts with a good model of that service that you can change. The same goes for helpers, tasks for a certain model, switching the lead, the second terminal, schedules and the phone.
- A service with hundreds of models, such as OpenRouter, no longer pushes other services out of the lists.

## [0.1.0-alpha.38] - 2026-12-29
### Added
- **Another terminal beside a running build.** "+ Terminal" in Build opens a plain terminal, or Claude Code, Codex, Antigravity or OpenCode with the model you choose, while the lead goes on. Both are on the screen, side by side in a wide pane and one above the other in a narrow one.
- **Its work is part of the build.** The new terminal gets a task in the list. An AI there says itself how far it is; for a plain terminal the lead can set the state, and so can you. The lead can read what the terminal shows, without the keys that X-RAY recognises and without answers to password questions. Work that was not finished goes back to the list when the terminal closes.
- An AI beside a build works in the project as the lead may, but never on its own without asking, with all protections off, or with the accounts for publishing.
- **The terminal of a build is easier to reach on the phone.** A phone that may not see the terminals yet shows a clear card under Build. One press asks your computer, and after Allow there, the live terminal opens on the phone with a box to reply.

### Fixed
- **Ctrl+V pastes into the terminals.** The terminal took the keys for itself, so a copied API key never arrived where OpenCode or another app asked for it. Ctrl+Shift+V and Shift+Insert paste too. A copied picture still goes to Claude Code with Ctrl+V.
- The pane of a running build no longer gets wider than its place, which cut off the buttons at its right side.

## [0.1.0-alpha.37] - 2026-12-29
### Added
- **Command Code** among the services in Add AI: one key for many models, through OpenCode. Its models then appear in Build with their logo, and Usage counts them under its name. The key is one from Command Code's own site; its Go plan does not allow keys for other apps.

## [0.1.0-alpha.36] - 2026-12-29
### Added
- **Terminals on the phone.** A build on the phone has the button "Open the terminal": the terminal of Claude Code, or of any other AI that X-RAY started, live and in colour, with the lines from before. Tabs for the others, keys for Esc, arrows, Enter, Tab and numbers, a text box, and a microphone (in the Android app, and in the browser over https).
- **Terminals is a right of its own** for each phone. A phone that was connected before does not have it until you switch it on, on the Phone page. Only Esc and Ctrl C work while a program asks for a password, keys that X-RAY recognises are blacked out, and text that a program hides is not sent.
- While a phone looks, the terminal has the width of the phone, and the computer says so. It gets its own size back when the phone leaves.
### Changed
- **Remote desktop on the phone.** A strip at the side scrolls, two fingers scroll without zooming by accident, and Keyboard, Touch or Trackpad, Fit, Screen and End have their own buttons. Turning the phone keeps the picture.
- **The Phone page on the computer** shows in motion what the phone can do, the code inside a drawn phone, which phones are connected now, and a switch with a short explanation for each right. It stands still when the system asks for less motion.

## [0.1.0-alpha.35] - 2026-12-29
### Added
- **Build remembers its form.** What you wrote and chose for a new build stays while you look at another page, at a running build or at another project, and after X-RAY was closed. Each project keeps its own text, until its build starts or you press the new Clear button. "Full permissions" is never kept.
- **AI apps & services, a page of the settings.** The same panel as Add AI in Build: install, sign in, second profiles and services. The panel in Build has a button that leads to it.
- **DeepInfra** among the services: one key for many open models.
- **Logos** in the lists of apps, services and models, and icons beside the parts of Build.
### Fixed
- **Resizing.** X-RAY draws itself smaller in a small window, down to three quarters, so that the same parts fit. A page inside it used to keep the width of the window from before, so that its right side could not be reached; it follows the window now. The menu on the left scrolls when it does not fit. On five window sizes every button, field and link of all 15 pages can be reached.
- The zoom keys change only the window they are pressed in, when it is a window of its own.

## [0.1.0-alpha.34] - 2026-12-28
### Added
- **See your agents work, on the phone.** A build on the phone now shows "Who is working", as the computer does: each AI with its logo, the tool it uses, its task, how many of its tasks are done, and the files it changed last. It follows by itself. The cards on the phone's Home and in the list of builds show who is at work too. Names of files are sent, never their folders.
### Changed
- **A Dashboard to look at.** Real logos of YouTube, Instagram, X, Reddit and your accounts, a ring that closes when today's goal is reached, the last seven days as bars, and clear coloured icons for uploaded, scheduled, later and blocked. Every film in the list shows its own thumbnail, and the three agents show the bots they are.
- The Videos line on Home shows the same logos and rings.

## [0.1.0-alpha.33] - 2026-12-28
### Changed
- **Publishing is now the Dashboard, for every project.** Choose any of your projects at the top, also one that has put nothing online yet, or see all of them together: what went out today, how much each one has, and its browser profile. Your choice is remembered.
- **The accounts of the project** stand above its numbers: its browser profile, and its GitHub, Vercel and other accounts. Two accounts on the same platform are told apart by their names.

## [0.1.0-alpha.32] - 2026-12-28
### Added
- **Three agents for your videos.** One press on the Publishing page makes a Video Maker, a Poster and a Content Checker, all with the newest Claude Opus. The Video Maker makes a film from your prompt and stores it with script, thumbnails, texts and captions. The Poster puts finished films online every day. The Content Checker looks every evening whether enough went out, learns what works, and asks the other two for what is missing.
- **You stay in charge of them.** One switch turns their daily work off. What they know stands in files of your project (`.xray/content`), which you can read and change. They post in your name on the accounts you are signed in to, and stop at sign-ins, codes and limits.
- **Every video in one list.** Publishing reads the folder of your films (`launch-video` or `videos`), so a new film is there at once, also when nothing is planned for it. It shows today's count for each platform and what is missing in a film's folder, and filters by kind.
- **Videos on Home:** one line with today's posts.
- Claude Opus 5.6 in the list of models, with its price.

## [0.1.0-alpha.31] - 2026-12-28
### Added
- **More than one profile of an AI app.** If you start a second sign-in of Claude Code or Codex in a terminal, for example with a command `claude2`, X-RAY finds it by itself. Its limits and its tokens stand beside those of the first one in Usage, on the phone and as a ring of its own on the left.
- **Profiles in Build.** Such a profile can lead a build, help in it, take tasks and carry on for another one, also in schedules. It helps only where you choose it, and on this computer only.
- **Add profile** in Add AI makes one more sign-in for Claude Code, Codex or OpenCode. "Take off the list" leaves its folder and its sign-in as they are. Antigravity can keep only one sign-in.
- **Which account is which.** The address of each Claude account stands in brackets behind its name, in Build, Usage, Schedule and Add AI, and on the ring at the left. A second one has a red icon and a red ring. The address stays on this computer.
- Agents can use the profiles of Claude Code and Codex as accounts.
### Fixed
- When you continue a build, the models you had chosen for the lead's team stay chosen. If none of them is ready, the lead works alone instead of taking every app.

## [0.1.0-alpha.30] - 2026-12-27
### Added
- **Every page in a window of its own.** The button at the top right opens the page you see in its own window, for a second screen; a right click on a page in the menu does the same. The button at the top is on Windows only, the right click works everywhere.
- **Pins for everything behind the three dots.** Agents map and Connectors can stand in the menu too, and the pins are always in sight there. Right click and Unpin takes a page out again.
### Fixed
- **Windows fit the screen you put them on.** A window that you drag to a smaller or larger screen takes the same share of it, instead of keeping its old size and hanging over the edge. On Windows.
- With a pairing code open in two windows, closing one no longer ends the code of the other.

## [0.1.0-alpha.29] - 2026-12-27
### Added
- **Publishing.** A new page shows, for each platform, what of a project is uploaded, scheduled, planned for later or blocked, with the reason, and a link to every post. It reads `.xray/publishing.json`, which the AI that publishes keeps, and follows changes by itself.

## [0.1.0-alpha.28] - 2026-12-27
### Added
- **Goals and tasks on the phone, as on the computer.** Open a build in Build: add a goal or task, change its words or state, make a task a goal, remove it. Goals and tasks come first now, and the map and the files are a tap away. You can also name a build and take an ended one off the list. The phone needs "May control builds" and "May start builds" for this, and the remote desktop too while a build has full permissions.
- **Remove in Build on the computer** works for every goal and task, also finished ones and in ended builds. Press twice.
### Fixed
- **Typing on the iPhone.** The keyboard no longer closes and the text is no longer lost when the connection drops for a moment. The text box stays in sight above the keyboard, each time it opens, Safari no longer zooms into it, and sending a message or adding a task keeps the keyboard open.
- **The bar at the bottom of the phone** gives way while you type and answers the first touch afterwards. Pressing Build again goes back to the list of builds.
- A connection that dropped right after pairing was called "Pairing was rejected", and did not come back by itself.
- Remote desktop on the phone: delete works on after the field is empty, and the keyboard no longer turns the layout round.
- When a change on the phone cannot go through, the reason is beside the button.
- What you took out of the goals stays out when another AI takes over, and what you change in the request when you continue a build becomes a goal of its own.
- A build that could not be started puts back the goals that were in the folder before.
- More kinds of paths are blanked out before goals and tasks go to the phone.

## [0.1.0-alpha.27] - 2026-12-27
### Added
- **Alt+Q in Agents.** A card in the list of agents names the shortcut that asks an agent about a part of your screen, and shows with a small animation how it goes: press, drag over something, ask. A click on the card does the same. It says so when another app has the keys, when they are switched off, and when there is no agent yet.
- **Shortcuts in Settings.** The page that was called Keyboard now has every shortcut in one place, with those of OpenDive, Build and the map.
### Fixed
- **The title bar moves the window along its whole length.** With one of X-RAY's pages open, a chat behind it could take most of the bar away, so that only its ends could be dragged.

## [0.1.0-alpha.26] - 2026-12-27
### Added
- **Build on any machine.** Add Linux or macOS computers you reach with ssh, at home or rented. With the switch on, new builds go to the one with the most free processors and memory. Set each machine to Prefer, Normal, Less often, or Only when I choose it. A build runs whole on one machine. Windows machines cannot be such a machine yet.
- **Standby and moving builds.** Keep a machine standing by: it gets a copy every two minutes and takes over by itself about four minutes after this computer is gone; when you are back, the build here ends and you see the one there (if only the connection breaks, both may work for a while on their own copies). You can also move a running build with "Go on on another machine" and bring it back with "Go on here". X-RAY offers to install missing Git, tmux and AI apps, and asks once for each project and machine before sending. The whole Git history goes along, while what Git ignores (such as `.env`) stays here; unmerged helper branches stay behind on a move. Work comes back as branches of its own without touching your open files. X-RAY rents nothing, has no servers of its own, and never sends your sign-ins or ssh keys.
- **Changes view** beside Visual map and IDE mode. See every changed file with its lines, add line comments to send to the lead, commit, push, and open or inspect pull requests with their checks. X-RAY saves a checkpoint before each build and each hand-over, and you can go back to one. It never forces a push.
- **OpenDive reacts at once to what it waits for.** "Press the button as soon as the lamp is green": it looks at that place many times a second on your computer and clicks without asking the AI each time. Moving the mouse, a key or Stop ends it. It never clicks what you have to confirm.
- **Tabs in Build can be closed and named.** Every build and terminal has a cross. What still runs is asked about and stopped first. A right click on the tab changes its name, and the name stays when another AI takes over.
- **A click of yours stops OpenDive** while it clicks and types for you. It goes on listening. Moving the mouse or typing still only makes it wait. You can switch this off on OpenDive's page, under Options.
- Every card that OpenDive writes on the screen has an X when the work is over, and one "Clear" button takes all of them away. The island has an X in every state.
### Changed
- **OpenDive listens better.** It acts on the first part of a sentence while you still say the rest, what you said last counts first ("open Chrome, no, Spotify"), a stop inside a sentence works, and your voice interrupts it while it reads an answer aloud. In a simulation without a model: 0.55 s instead of 1.9 s from the last sound of a first part to its first step.
- Boxes, circles, arrows and labels fade 12 seconds after the work is done.
- Closing the island stops the work too.
### Fixed
- A stop takes everything off the screen at once, also when nothing was running, and nothing from before it is drawn afterwards. "Stopped." is gone after a moment.
- A request right after a stop no longer waits for the old answer of the AI to end.

## [0.1.0-alpha.25] - 2026-12-26
### Added
- **OpenDive understands the languages of your region.** In India it listens for English, Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi and Urdu, also mixed in one sentence, such as "YouTube par Kesariya gaana chalao". The list comes from the region Windows is set to, for every country. You can change it on OpenDive's page.
- **Names of songs and films are looked at twice.** When the first model is not sure, a larger one listens too, and the AI gets both versions together with the region you live in.
- **OpenDive on your phone.** Say or type what your computer should do, and follow every step with a picture of the screen after it. Stop it or go on from there. What has to be confirmed is still confirmed at the computer.
- **Token usage on the Agents page:** all agents together or one of them, for today, 7 or 30 days, split by Claude, Codex, OpenCode and Antigravity, with the models.
### Changed
- For languages other than English, up to 1.4 GB of speech files download by themselves once. In a region where only English is spoken nothing changes.
- A phone that you connected before gets OpenDive only when you tick it under Phone. A newly connected phone may use it at once.
- The website says at the top that OpenDive is inside. The README follows the website of today, with a loop of it instead of the old picture, and new pictures of the app.

## [0.1.0-alpha.24] - 2026-12-26
### Changed
- **OpenDive goes on until you stop it.** It no longer ends or closes by itself: not after a task, not after some quiet minutes, not when you click somewhere else, not after an answer that broke off, and not when it is stuck. Then it says so once, waits, and looks again when the screen changes. Say "stop", press the square, press Esc twice, or close the island.
- **It keeps helping while you use the mouse and keyboard.** It still sees the screen, answers you and writes notes. Only its own clicks and typing wait, and they are planned again when you let go.
- **The text boxes on the screen come with every AI,** not only with Claude and Codex: also with OpenCode, with your own server (Ollama, LM Studio, vLLM and others), and with what a live voice model says. When a model answers in plain sentences, these are shown too.
- Wishes without an end, such as "play this" or "help me with this", stay open until you end them.
- "No, the other one", "wait" and "stop scrolling" change the work and no longer end it. "Thanks" and "never mind" no longer close the island.
### Fixed
- When OpenDive's engine stops unexpectedly, it starts again and the work goes on.
- A live voice model goes on after you used the mouse.
### Good to know
- While OpenDive works, pictures of your screen go to the AI you chose, now also while you use the mouse yourself. The microphone stays open until you close the island.
- It still ends when the limit of your plan is used up, when you have to sign in, when an AI has never answered at all, or when it fails several times in a row.

## [0.1.0-alpha.23] - 2026-12-26
### Added
- **A Mac version of today's X-RAY,** for Apple silicon and Intel, with the bots. The last one was alpha.9. OpenDive is Windows only. A new version is announced, and you download it from the release page.
- **OpenDive keeps everything you asked for in mind.** Old and new requests stay open together, and the newest comes first: "dark mode" said in the middle of a form was done 2 to 3 seconds later, and the form was finished.
- **Do everything without asking:** a switch on OpenDive's page and in the island. Then no step waits for Confirm, also not sending, closing or deleting. It is off at first, only you can switch it on, passwords stay with you, and "stop" and Esc twice always work.
- **OpenDive starts to think while you still speak,** and carries nothing out before you have finished.
- **It watches for you:** "press the button whenever the lamp is green" goes on until you stop it.
- **It draws:** a clock with circle, numbers and hands in about 12 seconds.
- **Better speech to text for English:** Cohere Transcribe 2.0 Nano, 512 MB, runs on your computer. It got fewer words wrong than the model before in all our tests, with an Indian accent 18.8 instead of 20.8 %, and is faster. It downloads by itself while the earlier one goes on working.
### Changed
- **A project is asked about once.** X-RAY keeps the accounts, the settings of the last build and what you agreed to, for the project and all its Git worktrees. It asks again only when a build wants more than that, or when an account does not work any more.
- **Goals and tasks come first** in a running build again. Who is working stands below them.
- Dragging is about three times as fast.
### Fixed
- The name of the open page vanished in the wide menu.
- "Overlay hidden" and other notes of OpenDive's engine do not appear any more.
- The way "right" was not heard while OpenDive worked.
- An account that a service had refused could count as signed in again when the network was gone.

## [0.1.0-alpha.22] - 2026-12-26
### Added
- **OpenDive carries out short commands at once,** without asking an AI: "scroll down", "next tab", "go back", "zoom in", "undo", "press Enter", "open Notepad", "open github.com", "again". On our test page the page began to move 0.4 seconds after the request arrived. What it cannot do that way goes to the AI as before.
- **OpenDive answers at the place it speaks about:** a note beside each thing, with a box around it, and numbered notes for several steps.
- **Who is working** is always open above a build's goals and tasks: each AI, its task, the files it changes, and whether it waits for you.
### Changed
- **The square, flat look is back** in the whole app. The island and the bots stay as they were.
- **What you say is written down during the pause** after it, not when the pause is over, so OpenDive starts sooner.
- **Less work while nothing happens:** measured on one computer, in percent of one processor core, Home went from 10 to 3, Usage from 9 to about 4, and Build from 20 to between 4 and 12.
- A build that nobody watches asks for the limits every 20 seconds, and every 5 seconds once one is 80 % used.
### Fixed
- In a build, the switch between goals and tasks did not change what was shown.
- OpenDive asks for Confirm in more cases: "Delete account", "Remove everything", "I agree" to terms and the like, also with long names.
- While a Confirm card is open, new words wait until you answered it. Before, OpenDive said that it cannot see the screen.
- Steps after one that was refused are no longer carried out, and typed text keeps its spaces.

## [0.1.0-alpha.21] - 2026-12-24
### Added
- **OpenDive acts while it thinks.** The AI writes short lines, and each is carried out as soon as it is there. A form of 14 steps took 4 to 5 seconds in our trials with Claude Sonnet.
- **Notes on the screen:** answers, circles, arrows and marks appear beside what they are about, and do not catch your clicks.
- **It follows things that move** and clicks them, about 210 times a minute on our test page.
- A square in the island stops it.
### Changed
- **OpenDive goes on by itself after you used the mouse.** Before, it waited for Go on. To stop it, say "stop", press the square or press Esc twice.
- What you say in the middle of a task changes the plan at once.
- **When it asks for Confirm:** a click on a button that is called Send, Delete, Pay or similar asks now. Enter in a search field, an address bar or a text editor does not ask any more, nor does deleting letters in a text. It goes by names, so it can miss one.
- Reading answers aloud is off at first. You can switch it on.
### Fixed
- It could stop in the middle of a task and say that it is done. Now it looks once more before it ends.
- Long texts are written much faster, and Notepad does not lose letters.

## [0.1.0-alpha.20] - 2026-12-24
### Changed
- **OpenDive's microphone stays open for the whole conversation.** Before, it closed after each sentence, and what was said in between was lost. It learns how loud the room is, so a quiet microphone is heard too, and keeps the first sound of each sentence.
- **OpenDive starts sooner:** a request goes to the AI together with a picture of the screen. In our trial Claude's first click came 2 to 3.5 seconds after the request.
### Fixed
- Two sentences said quickly could arrive in the wrong order, and one that began together with an answer was lost.

## [0.1.0-alpha.19] - 2026-12-24
### Added
- **OpenDive is one continuous conversation.** It stays open, listens while it works, takes changes between two steps, reads its answers aloud and goes on with the next request. Move the mouse to take over, press Go on to continue.
- **Who thinks in OpenDive:** Claude, Codex or OpenCode with your plan, a live voice model with your key (Gemini Live, Qwen Omni), or a server of your own.
- **Accounts connect by themselves.** X-RAY starts the sign-in of GitHub, Vercel or Supabase, opens it in the browser profile you chose, presses Allow, takes the mailed code from that profile's Gmail, and keeps the account. Or you press Allow in your own Chrome.
- **A build asks for its accounts beside the terminal:** use one that is there, connect one, paste a token, or "Not needed". The choice is kept for the project, and the build goes on with it by itself.
### Changed
- OpenDive's engine is [DeskDive](https://github.com/lymvista/DeskDive) now. It sends pictures of the screen to the AI you chose; the old one sent names of buttons. So it asks for your agreement again.
- The map is only a map. X-RAY's pages load half as much when they open.
### Fixed
- **Visual map, IDE mode and Own window did not react to the mouse.** Windows took the clicks for moving the window.
- A build did not start when it was not clear which account a project uses.
- Automatic setup opened a browser that was signed in to nothing, and went through each website slowly.
### Removed
- The old OpenDive engine, its download of a local model (a button deletes the files), requests without a model, and Gemini through Antigravity in OpenDive.
- The map's timeline, playback, speed, filter, side by side, legend and levels of detail.

## [0.1.0-alpha.18] - 2026-12-24
### Added
- **Talk to OpenDive.** It listens in the island, writes down what you say on this computer, and carries it out about half a second after your last word. It opens the first program while you still speak. Say "stop" to stop it, or say something else to change what it does. A yes must be pressed: a video could say it too.
- **More that OpenDive does:** websites and searches, right and double click, drag, minimize, maximize and close windows, sound and music keys, and short answers about what is on the screen. It also starts from an empty desktop.
- **Show me:** it points at each place, and you do it yourself. "Teach me how to..." does that by itself.
- **Your own words with one press:** use your Claude, Codex, Gemini or OpenCode plan. Speed and color of the island are in Options.
- **The first start installs everything** that is missing: the AI apps, the speech files and, if you want, a model for this computer. Settings can show the whole first start again. Bots, chats and accounts stay.
- **Downloads** on the page of OpenDive and in Settings say what is there and what is missing. A mark in the menu shows it too.
### Changed
- The island is about half as wide. OpenDive opens in it small and listening; its keyboard button makes it larger to type. Ctrl+Alt+Space also stops OpenDive while it works.
### Fixed
- **X-RAY's pages did not open any more** once OpenDive had been switched on and the app was started again.
- A question of OpenDive could be cut off and could not be answered.
- Stopping a build in the installed app could leave its programs running.

## [0.1.0-alpha.17] - 2026-12-23
### Added
- **OpenDive, experimental.** Say what to do in the island at the top of the screen (Ctrl+Alt+Space), and it clicks and types on this computer. It proves each step and asks before it sends, buys or deletes. A click, a key or Esc twice stops it. Off until you accept its warning. Windows only. Works without a model for plain requests, and with a local model, Ollama, LM Studio, any compatible server, or your Claude, Codex, Gemini or OpenCode subscription, each with its models and effort, for free ones. A program of its own in `opendive/`.
- **Profiles for your accounts.** Main, Work and as many as you like, each with its own WhatsApp, Gmail, Instagram and so on. Bots choose the right one.
- **The browser extension during setup.** X-RAY sees whether Claude in Chrome is in the chosen profile, opens its page there when it is missing, and goes on by itself after you press Add to Chrome.
### Changed
- **A phone connects by scanning the code alone** and may then do everything, also use the remote desktop, until you untick a box. The computer shows a message when one connects, and asks before a remote desktop only if you switch that on. Phones that were paired before keep their boxes; "Allow everything" ticks them all.
- **The phone app fills the screen,** without a white strip at the top. The remote desktop fills it too, upright and turned, with its buttons floating above.
- **Much simpler.** Home asks one question. The menu is one short list and "More". The first start has four short steps, each with a moving example: several AIs that build together, agents, OpenDive, and the phone. Accounts are in one place on the left.
- **Light glass and round corners,** also for the island. The title bar has the colour of the app.
### Fixed
- On a large window the pages of X-RAY were squeezed into a narrow column. They now grow with the window.
- Nothing opens OpenBot's site, its extension or its links any more. Sign-ins return to X-RAY itself.
### Removed
- From the menu: Dashboard, Workflows, CRM and e-mail pages. The usage rings and the Usage page stay in the bar on the left. What you pinned yourself stays, and a right click on the menu brings back the rest.
- On the phone: Live, Replay, Changes and Hardware.

## [0.1.0-alpha.16] - 2026-12-22
### Added
- **Remote desktop on your phone,** with touch, trackpad, keyboard and mouse: OpenBot's own remote desktop (Sunshine and Moonlight Web), carried by X-RAY's encrypted phone link. Off until you allow it for a phone, and the computer asks each time unless you switch that off. The picture goes directly from the computer to the phone; there is no relay for it.
- **Accounts for your bots:** WhatsApp, Instagram, Reddit, X, Gmail, Facebook, Threads, LinkedIn, TikTok, YouTube, Telegram, Discord, Pinterest, Outlook and any other website. You sign in yourself, in the bots' own browser. One switch for each site.
- **The phone app does what the desktop does:** Home, a team from one prompt, channels, planned builds and routines, usage, accounts, and the rings of what is left.
### Changed
- **Bots at work is now Agents map.** Each bot looks like itself, in its own colour, with a small badge for the AI app that runs it.
- Usage is no longer shown in Build. It is in the bar on the left.
### Fixed
- Automatic setup with Claude in Chrome: Claude opens a tab of its own, because it cannot see the one X-RAY opened. It says why it stopped, and there is a button to try again.
### Removed
- The Build Manager's page. Its bot, and builds in several projects from one sentence, stay.

## [0.1.0-alpha.15] - 2026-12-22
### Added
- **One plus button for every AI,** in Usage, Build and the Build Manager. It installs an AI app, signs you in, or adds a service through OpenCode: DeepSeek, OpenRouter, Grok, Gemini, Kimi, GLM, MiniMax, Mistral, Groq, GitHub Copilot and more. You type keys into OpenCode's own terminal.
- **OpenCode leads and helps in builds,** with its free models or those of your services. The Build Manager lets you choose who leads and with which model.
- **Helpers by themselves.** The lead decides from your request whom it needs.
- **Any model, at any time.** Choose the models that may help before a build or while it runs, and give certain tasks to a certain model.
- **The phone app is a whole app now.** Chat with your bots, answer and allow what they ask, make and change them, see what is planned, and build with the visual map or the files of the project beside the plan. The bots walk there too. Using the bots is off until you allow it for a phone.
- **Maps in a window of their own.**
- **Usage per service,** with cost, for everything that runs through OpenCode.
- **AI apps stay up to date** by themselves, also those of the bots, while nothing works. There is a switch in Add AI.
### Changed
- The Build Manager is one box with everything in it. The icons in the menu have colours.
- Agents and Threads showed the same, so only Agents is left. The threads of a bot are in its chat.
### Fixed
- **The camera opens on iPhones.** The website forbade it, and the reader for the code came from another server. X-RAY has its own reader now. Not tried on a real iPhone yet.
- X-RAY did not find OpenCode when it was installed with npm.
- The check of the website on GitHub failed for every change.
### Removed
- **Whole PC.**

## [0.1.0-alpha.14] - 2026-12-22
### Added
- **Build Manager,** on a page of its own and as a starred bot. Say what you want once: it knows every project in your folders, picks the right ones or makes a new one, and starts a build in each at the same time. You confirm once.
- **Bots at work:** a live map of what each bot reads, writes, searches, opens and asks the others, like the map in Build. It is never saved.
- **Accounts for each Chrome profile.** Choose three profiles, and X-RAY connects a GitHub, Vercel, Supabase and Cloudflare account for each: by itself with Hutch, in your own Chrome with Claude in Chrome, or by hand. A project uses the accounts of one profile, so several push and deploy side by side.
- **X-RAY's own phone app is back,** for Android and as a web app for the home screen, without an account. It can start builds when you allow that for the phone.
- **Bots can write to your friends** on WhatsApp or X, in their own browser. You sign in there once.
- A short film about Build in the first start.
### Changed
- **X-RAY does not use OpenBot's services any more.** No account, no OpenBot phone app, no servers of others. The star button, help, feedback, news and updates lead to X-RAY.
- **Bots are made of blocks,** each with its own shape and colour. They walk while they work, and need far less of the processor than before.
- The first start is new and shorter.
- Projects that lie in a watched folder can be built in directly. The folder that holds them is enough.
### Fixed
- Yes mode answers the folder question of Claude Code, Codex and Antigravity. Before, a build could wait there.
- The bots' browser gave a name that some websites did not know, and long build lists could cover the terminal.
- A window could close and open again when a page covered a message field that you were typing in.
### Removed
- Settings for an OpenBot account, billing, invitations and hosted servers.
- Connectors that only work through OpenBot's service: Slack, Discord, Telegram, Gmail and the Google apps, and Meta Ads. Bots can open these sites in their own browser instead. The GitHub connector still signs in with GitHub through the app that OpenBot registered there.

## [0.1.0-alpha.13] - 2026-12-22
### Fixed
- **Home, Build, Usage, Whole PC, Accounts and the other pages of X-RAY did not react to the mouse** in alpha.12. All of them do again.
- Schedule had nothing to add with. It now has **Schedule a bot** and **Schedule a build**, and lists the builds that are planned.
- Notices about updates lay on top of buttons and stayed there. They are at the bottom now and go away by themselves.
- The code for signing in a phone is much larger, so that a phone camera can read it.
- X-RAY does not ask for an account again after the computer stopped unexpectedly.
### Changed
- **Build is connected with the rest:** the menu shows when a build runs or waits for your answer, and every page tells you when one is finished, stuck or passed on.
- **Much lighter:** about half the memory and a quarter of the processor time while nothing happens. AI programs that no bot uses stop after a minute, moving bots cost less, and the floating bot dock is off until you switch it on in Settings.
- OpenBot's advertisements in the list of agents are gone.

## [0.1.0-alpha.12] - 2026-12-22
### Added
- **A team of bots.** The app is now a fork of [OpenBot](https://github.com/openbot-hub/openbot) 0.94.0 in X-RAY's look: bots with their own model, memory and files, channels, threads, connectors, skills, workflows, schedule, library, email, and its settings. It works without an account and without OpenBot's analytics.
- **A whole team from one prompt.** Describe it, or paste a script, at the top of the list of agents. X-RAY names up to 8 bots, writes their instructions, puts them in one channel and, if you want, gives them the job.
- OpenBot's computer use is left out: bots get no tools for your screen, mouse or keyboard.
- X-RAY's Home, Build, Usage and Whole PC are in the same menu, which can be collapsed and expanded. Accounts, Automatic setup, Browser profiles and Browser automation are pages in Connectors.
- **Share the work equally:** choose the models that help, also several of one app, and the lead gives each about the same number of tasks, up to 12 at once.
- **IDE mode in colour:** highlighting for 17 languages, tabs, line numbers, file icons and the state of each file in Git.
- The first start explains Build and the other pages of X-RAY, lets you choose folders and switch Hutch on or off, and connects your accounts automatically.
- **A switch for Hutch in Settings,** under Live view, Hutch & folders. When it is off, new builds and Automatic setup do not use it.
- Bots drawn as pixels, with stepped edges in their own colour and black eyes, robot hands in the same style, a new mark, and a Dynamic Island with teeth.
### Security
- An update is checked when it is downloaded, again before it is installed, and once more just before it runs. Only the newer version that was offered, with X-RAY's own signature, is installed.
### Removed
- The page **AI apps**. Importing files and the Claude Code hook are in Settings, under Live view, Hutch & folders.
- X-RAY's own phone page is not in this version. Phones connect with OpenBot's app, which needs an OpenBot account.
- The pages **Files**, **Web & programs** and **Steps**. The map and its details panel show the same activity.
### Changed
- **A simpler, lighter map.** One node for the files of a folder, for an agent's programs, tools and pages, and for the addresses of one owner, with one line between two things. Double-click a group to open it. While it is live the map is worked out at most twice a second and drawn at most 30 times a second. Settings has the earlier levels of detail.
- The Build panel can be dragged nearly to the left edge of the window.
- **X-RAY only shows live activity.** The "Live only / Record" switch is gone, and what the live view sees is never written to disk. The timeline still lets you look back while X-RAY is open.
- Recordings made by older versions stay on Home, under "Saved recordings", until their time runs out or you delete them in Settings. "Side by side" appears only when there is one to show.
- Imported files always get their own entry on Home, also while the live view is on.
- Saved entries expire by the day they were saved. An import of older work used to vanish at the next start, and the size limit could delete newer entries first.
- A recording that is deleted also closes on the map.
- First setup no longer asks how long to keep recordings.
- The MCP server reads the saved database, so it now finds only imports and older recordings, not live activity.

## [0.1.0-alpha.11] - 2026-12-22
### Added
- **Automatic account setup** for GitHub, Vercel, Cloudflare, Supabase and Hostinger, during first setup and under Connectors. X-RAY uses accounts that are signed in already, then tokens in the environment and in the `.env` files of watched folders, and makes the missing ones in a separate Chrome with Hutch. Claude Code or Codex, with the model you choose, proposes each step. X-RAY checks the step, takes the new token itself, asks the service about it and stores it encrypted. The assistant never sees a token, a code or a mail. It works in the background and can be stopped at any time.
- **Codes by mail,** off until you switch it on: X-RAY reads the newest mail from that service in your own Gmail and types the code. Passwords, passkeys, CAPTCHAs, and codes from an app or by text message stay with you.
- Home panels can be put in any order, and the menu can leave out pages you do not use.
- One-step phone pairing, connector icons, and a view of your screen on a phone you approve each time.
### Changed
- The menu has icons, also when it is folded. Every page has the same width and edges. Tiles on Home lead to their page.
- The Android app is signed with X-RAY's own key instead of a public test key. Remove an older copy once before installing this one; after that, updates install over it.
- The page headed "Connections" says "AI apps", like the menu.
### Fixed
- Guided setup failed every time after the first, and waited for a command in a terminal.
- The Build form and the map's buttons were cut off, and account cards had no space at their edges.
- Limits no longer flicker when a page is opened, and stand in the same order for every AI.

## [0.1.0-alpha.9] - 2026-12-21
### Added
- **Builds on your phone.** Progress, goals, tasks, limits, and whether an AI is asking you something.
- **Control from your phone,** off until you allow it for that phone on the computer: pause, resume, stop, or hand over to a helper of that build. Stop and hand over need a second tap. A phone can't start builds, type, answer questions or allow anything, and you can take the permission back at any time.
- X-RAY says when an AI is waiting for your answer, on the tab, above the terminal and, when the window is in the background, as a notification. It also tells you there when a goal is reached.
- **Phone** has its own page in the left menu, with steps for Android and iPhone. It was in Settings.
### Changed
- "Work on its own" and "May push and deploy" are off at the start of every build.

## [0.1.0-alpha.8] - 2026-12-21
### Added
- **Work on its own.** One switch at the top of Build, also during a build. The lead makes every decision, notes the reasons and goes on until all goals are done or only things are left that need you. A lead that stops early is started again, up to three times without progress. Each AI app keeps its own safety checks.
- **Connectors.** Accounts for GitHub, Vercel, Cloudflare, Supabase and Hostinger, several for each. X-RAY reads from the project's files which account it belongs to and shows it; you can choose another. Tokens are stored encrypted by the system. The sign-in on the computer is never switched.
- **Push and deploy, if you allow it,** with the accounts of the project and no others.
- **A browser for builds** with [Hutch](https://github.com/AbuCTF/Hutch), installed on request in X-RAY's own folder. Claude Code and Codex can use it. Sign-ins, codes and CAPTCHAs are handed to you.
### Changed
- The next AI takes over at 95% of a limit (it was 98%).
- The page "Connections" is now called "AI apps".

## [0.1.0-alpha.7] - 2026-12-21
### Added
- **Carry on from earlier work.** Open a project and X-RAY finds the sessions Claude Code, Codex, Antigravity and Gemini CLI had there, already during setup. The ones you pick go to the lead: what you asked, task lists, changed files and last answers. Their tasks start the progress bar.
- **Plan first.** The lead shows its goals and tasks and waits. You start it, add to it, or ask for a different plan and look again.
- **It goes on until every AI is used up.** At 98% of its limit the lead stops and the helper with the most left takes over with the goals, tasks, notes and the end of the terminal. When nobody has any left, the build waits and goes on by itself when the first limit starts again.
- **Live limits** for Claude Code, Codex and Antigravity, checked once a minute, on the Usage and Build pages. Asking uses no tokens.
- **Remove programs and services.** Whole PC lists everything installed and opens a program's own uninstaller. Services that did not come with Windows can be stopped, turned off, allowed again or deleted.
- **Mac version** for Apple silicon and Intel.
- A tour of the app after setup and after each update, with what is new. The title bar shows the version and whether it is the newest.
- The website says what X-RAY is for first, and has steps for every device and browser.
### Fixed
- In rare cases the local link to Claude Code's hook got a port number that nothing would connect to.
- A build can no longer be started twice in the same folder, and a hand-over waits until everything the old lead started has really ended.
### Security
- Two more reviews by Codex. X-RAY refuses services it cannot place, runs only the exact uninstaller you agreed to, blanks out keys it recognises before one AI's words go to another, and leaves out the thinking that some apps store.

## [0.1.0-alpha.6] - 2026-12-21
### Added
- **Build.** Describe what you want, choose who leads (Claude Code, Codex or Antigravity) and which others it may use, each with its model and its kind of work, and start. The lead runs in a real terminal beside the map, on your own account. Goals, tasks and progress update as it works, and you can add to them at any time. A different AI can check every change.
- **Your AI apps, found for you.** Build shows which ones are installed and signed in, and picks them the first time. The lead decides who does what.
- **Carry on any time.** Goals and tasks are kept in the project, so an unfinished build can be continued later, or handed to another AI with one button, for example when the first has used up its limit.
- **Your phone, from anywhere.** Scan the code with the camera: the phone view opens in the browser and can be added to the home screen. With "Away from home" on, it also connects over the internet, through a relay that only sees encrypted messages.
- **Android app** as an APK, and the browser extension as its own download.
- **Whole PC.** Every program and Windows service, what each connects to and how much it uses, as a map or as lists. With administrator rights it also shows bytes per site, site names, files being used and programs starting and closing. Live only, never saved.
- **Usage.** Tokens per model and day from the logs Claude Code and Codex keep on the computer, limits for Codex and Antigravity, and every running agent with Pause, Slow down and Stop.
- **Steps.** Every action of every agent in order, in plain words, with how long it took.
- **Updates.** X-RAY looks for a new version by itself, says so at the top, and installs it when you press the button. Each update must carry X-RAY's own signature.
- Site owners in brackets on the map, from an offline list of address ranges published by the networks themselves.
### Changed
- Charts have a scale, times, and the current, average and highest value.
- Fewer changes by "Unknown": X-RAY's own notes no longer count, and a change made while one agent's command runs is linked to it, marked unsure.
### Security
- Two reviews by Codex before release. Among the fixes: programs are started by full path, stop and pause check the program again at the last moment, and X-RAY never presses Enter in a terminal for you.

## [0.1.0-alpha.5] - 2026-12-21
### Changed
- **New look everywhere**: website, desktop app, browser extension, phone app, icon, tray and HTML report share one black-and-bone design. In the app, colour now means only two things: which agent, or something wrong.
- **Simpler app.** It opens on a Home page where you start recording or open a past one. Pages sit in one list: Home, this recording (Map, Files, Web & programs, Compare) and X-RAY itself (Connections, This computer, Settings). All map filters are behind one button, and events are described in plain words.
- The website is rebuilt: a replay you drive by scrolling, and a flight recorder drawn in dither dots with an x-ray scan. It loads about 98 KB of code (compressed) instead of a 3D engine.
### Added
- **Show in Explorer.** Click a file or folder on the map to find it in Windows Explorer, see its changes or copy its path. It only opens folders X-RAY may watch, and never runs the file.
- Setup can connect your browser: turn on the extension, load it and pair, all in one step.
### Fixed
- X-RAY no longer keeps `.asar` files in watched folders locked, which broke builds of Electron projects while recording.
- When the browser link cannot start because X-RAY is already open, the message says so.

## [0.1.0-alpha.4] - 2026-12-21
### Changed
- Replaying very large recordings is smooth: a 50,000-event replay went from about 14 frames per second to the display's full rate.
- The product is named **X-RAY** everywhere, with no byline. The repository is `x-ray`.
### Added
- **Browser extension** for Chrome and Edge, off by default. It reports the address, title and search words of pages in tabs you switch on, after pairing with a one-time code. Sign-in, mail, banking and local pages are skipped, and private windows are never seen.
- **Web references.** X-RAY shows what an agent searched for, which pages came back, which ones it opened and what it asked them, with titles and short descriptions. Zoom into the graph, select a page, or open Network & tools. Works with Claude Code and Codex, and picks up pages requested with `curl` and similar commands (marked probable).
- Plain-language owners for network connections (for example "Anthropic's network, which serves Claude"), worked out offline from a small table checked against the public address registries.
- OpenCode adapter: `adapters/opencode/xray-opencode.mjs run ...` reports sessions, tools, file writes, web activity and usage (Codex; extended for OpenCode 2.x by Claude). Not verified with a live session.
- Picking something in the command palette zooms the graph to it.
- Real logos for every AI tool and real icons for programs, tools and file types, across the graph, timeline, tables, inspector, command palette, website, README and mobile app. Programs without a bundled icon use the one Windows shows for them.
- Local read-only MCP server (`packages/mcp-server`) that lets an agent query its own recorded activity. It refuses to start without `--only-session <id>` or `--allow-all` (Antigravity; reviewed by Claude).
- Opt-in, read-only **View diff** for files in authorized folders: read on request, never stored, known secret patterns redacted (Codex; reviewed by Claude).
- Windows installer (NSIS, per-user) and portable zip via electron-builder, with a generated app icon. Unsigned. The packaged app was verified to start, create its store and run the bridge in an isolated profile.
- Symmetric watcher↔provider correlation (`link.inferred`) and probable linking of OS process trees to provider sessions by launch time (Codex; reviewed by Claude).
- Mobile protocol interop test: the phone's protocol code pairs with the real desktop `RemoteServer`. Mobile UI polish (Antigravity).
### Changed
- `Timeline` rebuilds only from the last checkpoint before out-of-order events. 50k-event load: 7.8 s → 1.8 s.
### Fixed
- Theme, contrast and motion settings were forgotten when the app closed. Light theme: graph lines and the logo are clearly visible.
- Session colours depend only on the session, so they no longer change between restarts.
- Dialogs keep keyboard focus inside and return it when closed. In split view, each Fit button affects only its own pane.
- Installing the Claude Code hook refuses script paths that are unsafe in a shell command.
- Pages opened by Codex were recorded as searches.
- The Claude Code hook now sends X-RAY only the fields it uses. Page text, command output and prompt text no longer leave the hook process, and very large tool responses are no longer lost.
- The graph re-fits when the window or pane is resized. Hosts no longer show their port twice, and IPv6 addresses are bracketed.
- The website listed Copilot as supported (X-RAY cannot detect it yet) and described Antigravity imports wrongly.
- **Wrong changed-line counts in Compare and the HTML report.** Each agent was credited with every agent's lines on files they shared (in the demo, Codex showed +106 instead of +49). Lines are now counted per agent, and unknown counts read "not reported" instead of +0. Affects alpha.1 to alpha.3.
- Correlation state (unmatched watcher observations, pending links) is now bounded by event time.

## [0.1.0-alpha.3] - 2026-12-21
### Added
- Opt-in end-to-end-encrypted LAN companion in the desktop app, with QR pairing, 6-digit fingerprint approval, trusted devices and revoke (Codex).
- Explicit, user-selected artifact importer for Antigravity, Claude Code and Codex plans, walkthroughs and diffs.
- Website section "Recorded for real", showing the actual three-agent capture, plus a refined x-ray hero with a scan plane, glass file glyphs, hairline conduits, and rendering that pauses when offscreen (Antigravity).
- Flagship README, changelog, roadmap and overnight report.

## [0.1.0-alpha.2] - 2026-12-21
### Added
- **First real simultaneous three-agent capture.** Claude Code (hook adapter), Codex (`exec --json` wrapper) and Antigravity (OS-level) ran on one project at the same time. X-RAY recorded the events and detected a real write overlap on `src/math.js`. The run is reproducible with `scripts/live-demo.ps1`.
- Portable non-admin collectors: workspace watcher, AI process tree and TCP sampler, per-process CPU and memory, device CPU and memory, and NVIDIA GPU via `nvidia-smi`.
- Native .NET collector with `etw` mode (reports `permission_required` when not elevated) and `poll` mode. 18 xunit tests, including real process, file and loopback TCP activity (Codex).
- Real-data end-to-end tests covering the hook bridge round trip, real filesystem changes, live PowerShell snapshots, and native collector output flowing into `Ingestor` with zero schema mismatches. Benchmarks published (Antigravity).
- Desktop app: live graph, flight-recorder timeline (1–20×, scrub, step, gaps), split live and history panes, inspector, files heatmap, network and tool observatory, compare, integrations with Claude hook preview, install and remove, hardware, settings, export preview, tray and start-at-login.
- CI workflow, staged secret scanner with a pre-commit hook, and architecture and privacy docs (Codex).
- Desktop hardening from a cross-model audit (Antigravity): IPC validation, only folders approved through the dialog, realpath canonicalization, symlink refusal, export digest checks, and keyboard and ARIA accessibility.

### Fixed
- The Codex wrapper spawned `codex` through a shell, which concatenated the arguments. That broke prompts and created an injection risk. Found during the first real capture.
- One OS-observed actor per provider. Same-provider helper processes are now descendants rather than new roots, which brought the real capture from 21 bogus sessions down to 6.
- Repeated processes per actor are collapsed in the graph (e.g. `powershell.exe ×48`).
- Settings files with a UTF-8 byte-order mark are now parsed.
- Timeline checkpoints no longer copy the dedup set, which took a 50k-event load from about 11 s to well under a second.

## [0.1.0-alpha.1] - 2026-12-21
### Added
- Versioned event envelope (zod) with redaction, sensitive-path exclusion and executable → provider mapping.
- Deterministic graph reducer with dedup, PID-reuse-safe process keys, child-process attribution, overlap detection, gaps, `Timeline` checkpoints (`stateAt(t)` equals a fresh reduce), projection and layout, lanes, session stats and graph diffs.
- SQLite store (`node:sqlite`, WAL, migrations, retention, crash recovery), ingest with scope and backpressure gaps, Claude Code hook parser, Codex JSON parser, export (JSON and standalone HTML, public-demo sanitizer), and a synthetic three-agent fixture.
- Product website with a 3D hero and interactive illustrative demos (Antigravity).
- Cross-model review of the collectors and core (Antigravity).
