/** What each version brought, shown once after an update. Newest first; keep it short. */
export const NEWS: { version: string; items: string[] }[] = [
  { version: "0.1.0-alpha.40", items: [
    "Build remembers the model you chose for each AI, such as DeepInfra or Command Code, when you look at another one and come back.",
  ] },
  { version: "0.1.0-alpha.39", items: [
    "DeepInfra, Command Code and every other service you connected now have a button of their own under Who leads, and can be helpers too.",
  ] },
  { version: "0.1.0-alpha.38", items: [
    "Open another terminal while something is being built: + Terminal, plain or with any AI. Its work shows in the goals and tasks of that build.",
    "Ctrl+V pastes into the terminals now, such as a copied API key.",
    "On the phone, one press under Build asks this computer for the terminals. Then you see Claude work there and can reply.",
  ] },
  { version: "0.1.0-alpha.37", items: [
    "Command Code is in Add AI: enter its key once, and its models appear in Build.",
  ] },
  { version: "0.1.0-alpha.36", items: [
    "See the terminal of Claude Code on your phone, and write or speak to it. For a phone you connected before, switch on Terminals on the Phone page.",
    "The remote desktop on the phone scrolls, and its buttons are easier to find.",
    "The Phone page shows what your phone can do, and what each phone may do.",
  ] },
  { version: "0.1.0-alpha.35", items: [
    "X-RAY grows and shrinks with its window, so that every part can be reached on a small screen too.",
    "Build remembers what you wrote and chose, for each project, until you start it or press Clear.",
    "Add AI is in the settings as well, now with DeepInfra, and every app, service and model has its logo.",
  ] },
  { version: "0.1.0-alpha.33", items: [
    "Publishing is now the Dashboard, for every project: choose one, or see all of them together, each with its own accounts.",
    "Three agents on the Dashboard make videos from your prompt, post them every day and check what works. One press sets them up, one switch stops them.",
  ] },
  { version: "0.1.0-alpha.30", items: [
    "Open any page in a window of its own: the button at the top right, or a right click in the menu.",
    "A window that you drag to another screen takes a size that suits it.",
    "Pages behind the three dots, such as Agents map, can be pinned to the menu.",
  ] },
  { version: "0.1.0-alpha.29", items: [
    "Publishing, a new page under Usage: what is uploaded, scheduled, planned for later or blocked on each platform, with a link to every post.",
    "It reads .xray/publishing.json in your project. Ask the AI that publishes to keep that file up to date.",
  ] },
  { version: "0.1.0-alpha.25", items: [
    "OpenDive listens for the languages of your region, also mixed with English. You can change them on its page.",
    "OpenDive is on your phone: say or type it there, and see each step with a picture. For a phone you connected before, tick OpenDive under Phone.",
    "The Agents page shows the tokens each agent used, and all together.",
    "For languages such as Hindi, up to 1.4 GB of speech files download by themselves once.",
  ] },
  { version: "0.1.0-alpha.24", items: [
    "OpenDive goes on until you stop it: say \"stop\", press the square, press Esc twice, or close the island.",
    "While you use the mouse it still sees the screen, answers and writes notes. Only its own clicks and typing wait.",
    "The text boxes on the screen come with every AI now, also with OpenCode and your own server.",
    "The microphone stays open until you close the island.",
  ] },
  { version: "0.1.0-alpha.23", items: [
    "OpenDive keeps old and new requests in mind together, and does the newest first.",
    "New switch under OpenDive: Do everything without asking. It is off until you switch it on.",
    "It understands English better, also with an accent. The new speech model downloads by itself.",
    "Goals and tasks are first in Build again. A project's accounts and answers are remembered.",
  ] },
  { version: "0.1.0-alpha.22", items: [
    "The square look is back. The island and the bots stay as they were.",
    "Say \"scroll down\", \"next tab\" or \"open Notepad\": OpenDive does it at once, without asking an AI.",
    "OpenDive's answers stand beside the things they are about.",
    "Build shows who is working, on what, and which files change. The switch between goals and tasks works again.",
  ] },
  { version: "0.1.0-alpha.21", items: [
    "OpenDive is much faster: it acts while it is still thinking, and checks the screen before it says that it is done.",
    "Use the mouse and it waits, then goes on by itself. To stop it, say \"stop\", press the square in the island or press Esc twice.",
    "It writes notes on the screen, beside what they are about. Reading aloud is off now; switch it on under OpenDive.",
    "It asks before it presses Send, Delete or Pay, and no longer for Enter in a search.",
  ] },
  { version: "0.1.0-alpha.20", items: [
    "OpenDive's microphone stays open for the whole conversation and hears quiet voices too.",
    "It starts sooner: the AI gets a picture of the screen with your words.",
  ] },
  { version: "0.1.0-alpha.19", items: [
    "OpenDive goes on listening while it works. Change your mind, or say the next thing.",
    "Accounts connect by themselves: X-RAY gets the code and presses Allow in the browser profile you choose.",
    "A build always starts. If it needs an account, it asks beside the terminal.",
  ] },
  { version: "0.1.0-alpha.15", items: [
    "One plus button in Usage and Build adds OpenCode, DeepSeek, OpenRouter and many other AIs.",
    "Your phone has your bots now, and Build with the map or the files beside it. Allow it under Phone.",
    "The lead of a build chooses its helpers by itself, and maps can open in their own window.",
  ] },
  { version: "0.1.0-alpha.12", items: [
    "X-RAY now only shows what happens live. The Record switch is gone, and live activity is never saved.",
    "Files, Web & programs and Steps are gone. Click anything on the map to see what happened to it.",
    "Recordings you already made are still on Home until their time runs out, or until you delete them in Settings.",
  ] },
  { version: "0.1.0-alpha.11", items: [
    "Connect your accounts automatically: X-RAY finds tokens on this computer, and for the rest the assistant you choose finds its way through each website in a separate Chrome. X-RAY checks each new token and stores it encrypted.",
    "It can also read sign-in codes from your own Gmail, if you switch that on. Passwords and CAPTCHAs stay with you, and it goes on by itself when you are done.",
    "A clearer dashboard: icons in the menu, the same edges on every page, and nothing cut off beside Build.",
    "Make it yours: change the order of the Home panels and choose which pages the menu shows.",
    "Phone pairing in one step, icons for every connector, and a view of your screen on a phone you allow.",
  ] },
  { version: "0.1.0-alpha.10", items: [
    "Hutch is now the default browser engine for builds unless a goal names another tool such as Playwright. It installs automatically into X-RAY's folder.",
    "Connectors now has tabs for Accounts, MCP servers, AI providers, Browser profiles, and Marketplace, and Schedule runs builds on a timer while X-RAY is open.",
    "Visual map / IDE mode toggle with a read-only file explorer and Open in VS Code, plus Live only vs Record to save events for replay.",
    "Yes mode (with safety blocklist), opt-in Full permissions, mid-build model switching, inline editing with auto-sorting, goal/task shifting, draggable panels, configurable dashboard, 5-second limits, and phone QR pairing fixes.",
  ] },
  { version: "0.1.0-alpha.9", items: [
    "Phone has its own page in the left menu, and your phone now shows your builds: progress, goals, tasks and limits.",
    "Allow a phone to control builds, and it can pause, resume, stop or hand them over from anywhere.",
    "X-RAY tells you when an AI waits for your answer and when a goal is reached, also while its window is in the background.",
    "\"Work on its own\" and \"May push and deploy\" are off at the start of every build.",
  ] },
  { version: "0.1.0-alpha.8", items: [
    "Work on its own: one switch, and the AIs decide everything and go on until the goal is reached. You can turn it on in the middle of a build.",
    "Connectors: your GitHub, Vercel, Cloudflare, Supabase and Hostinger accounts in one place. X-RAY sees which project belongs to which account and uses that one.",
    "A build may push and deploy, if you allow it, with the project's own accounts.",
    "Claude Code and Codex can use a separate Chrome during a build, with Hutch.",
    "The next AI now takes over at 95% of a limit.",
  ] },
  { version: "0.1.0-alpha.7", items: [
    "Open a project and X-RAY finds what Claude Code, Codex, Antigravity and Gemini CLI already did there. Pick the sessions to carry on from.",
    "The lead shows you its plan first. Start it, add to it or change it.",
    "At 98% of its limit the lead hands over to another AI, with the tasks, notes and context, until every AI is used up. Then it waits for the first limit to start again.",
    "Limits are checked every minute and shown in Usage and Build.",
    "Whole PC lists everything installed, removes programs and stops or deletes services that did not come with Windows.",
    "There is a version for the Mac.",
    "This tour, and the version beside the name at the top.",
  ] },
];

export type Page = "home" | "build" | "schedule" | "graph" | "usage" | "connectors" | "phone" | "settings";
export const TOUR: { page: Page; title: string; text: string }[] = [
  { page: "home", title: "Start here", text: "Watch your AI apps live while you use them as usual. X-RAY only watches the folders you chose." },
  { page: "build", title: "Build with several AIs", text: "Open a project, say what you want and choose who leads. If other AI sessions already worked there, you can carry on from them. The lead shows you its plan before it changes anything." },
  { page: "build", title: "Hutch is your browser engine", text: "Builds use Hutch for browser work by default unless your goal names another tool such as Playwright. X-RAY installs it into its own folder." },
  { page: "build", title: "It keeps going", text: "Goals, tasks and progress update while they work, and you can add to them at any time. When one AI runs out of its limit, the next one takes over from the same list. Turn on \"Work on its own\" and it asks nothing until the goal is reached." },
  { page: "schedule", title: "Schedule builds", text: "Run a build once, every hour, every day, on weekdays, on chosen days of the week, or once a month while X-RAY is open." },
  { page: "graph", title: "The map", text: "Every file, program and website an agent touched. This one is a made-up example. Click anything to see what happened, or to show a file on your computer." },
  { page: "usage", title: "What is left", text: "Tokens for each model, and how much of each limit is used. X-RAY asks again every 5 seconds." },
  { page: "connectors", title: "Connect your accounts", text: "Automatic setup in Connectors finds your accounts, and makes and stores the tokens that are missing. MCP servers, AI provider keys and the Marketplace are there too." },
  { page: "connectors", title: "Connect your browser profiles", text: "In Browser profiles, X-RAY makes its own random token and Hutch profile for each browser profile you pick. It does not read cookies or saved passwords." },
  { page: "phone", title: "Your phone", text: "Scan a code here and follow your builds from anywhere, on Android and iPhone. A phone can control them only if you allow it." },
  { page: "settings", title: "Settings, and updates", text: "Folders, looks, layout and more. The version beside the X-RAY name says when there is a new one." },
];
