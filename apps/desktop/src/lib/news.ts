/** What each version brought, shown once after an update. Newest first; keep it short. */
export const NEWS: { version: string; items: string[] }[] = [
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

export type Page = "home" | "build" | "graph" | "steps" | "pc" | "usage" | "integrations" | "settings";
export const TOUR: { page: Page; title: string; text: string }[] = [
  { page: "home", title: "Start here", text: "Record your AI apps while you use them as usual, or open a past recording. X-RAY only watches the folders you chose." },
  { page: "build", title: "Build with several AIs", text: "Open a project, say what you want and choose who leads. If other AI sessions already worked there, you can carry on from them. The lead shows you its plan before it changes anything." },
  { page: "build", title: "It keeps going", text: "Goals, tasks and progress update while they work, and you can add to them at any time. When one AI runs out of its limit, the next one takes over from the same list." },
  { page: "graph", title: "The map", text: "Every file, program and website an agent touched. This one is a made-up example. Click anything to see what happened, or to show a file on your computer." },
  { page: "steps", title: "Every step, in words", text: "The same recording as a list: what was read, changed, run and opened, in order." },
  { page: "pc", title: "Whole PC", text: "Turn it on to see every program, service and connection on this computer. You can stop things here, and uninstall them." },
  { page: "usage", title: "What is left", text: "Tokens for each model, and how much of each limit is used. X-RAY asks again every minute." },
  { page: "integrations", title: "Connect more", text: "Let Claude Code and Codex report exactly what they do, and add your browser." },
  { page: "settings", title: "Your phone, and updates", text: "Scan a code here to watch from your phone. The version beside the X-RAY name says when there is a new one." },
];
