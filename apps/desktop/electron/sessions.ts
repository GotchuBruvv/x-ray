import { parentPort } from "node:worker_threads";
import { findSessions } from "@xray/engine";
parentPort!.on("message", ({ id, folder, home }: { id: number; folder: string; home: string }) => parentPort!.postMessage({ id, list: findSessions(folder, home) }));
