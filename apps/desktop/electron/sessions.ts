import { parentPort } from "node:worker_threads";
import { findSessions } from "@xray/engine";
parentPort!.on("message", ({ id, folder, home, more }: { id: number; folder: string; home: string; more?: Parameters<typeof findSessions>[2] }) => parentPort!.postMessage({ id, list: findSessions(folder, home, more) }));
