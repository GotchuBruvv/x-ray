import { redactString } from "@xray/schema";

interface DiffLine {
  type: "+" | "-" | " ";
  oldNo: number | null;
  newNo: number | null;
  text: string;
}

export interface FileDiff {
  path: string;
  hunks: { header: string; lines: DiffLine[] }[];
  added: number;
  removed: number;
  truncated: boolean;
}

export const MAX_LINES = 5000;

export function parseDiff(path: string, patch: string): FileDiff {
  const result: FileDiff = { path: redactString(path), hunks: [], added: 0, removed: 0, truncated: false };
  let lines: DiffLine[] | undefined;
  let oldNo = 0, newNo = 0, count = 0;
  for (const row of patch.split(/\r?\n/)) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);
    if (header) {
      oldNo = Number(header[1]);
      newNo = Number(header[2]);
      lines = [];
      if (count < MAX_LINES) result.hunks.push({ header: redactString(row), lines });
      continue;
    }
    if (row.startsWith("diff --git ")) lines = undefined;
    const type = row[0];
    if (!lines || (type !== "+" && type !== "-" && type !== " ")) continue;
    if (type === "+") result.added++;
    if (type === "-") result.removed++;
    if (++count > MAX_LINES) {
      result.truncated = true;
      continue;
    }
    lines.push({ type, oldNo: type === "+" ? null : oldNo++, newNo: type === "-" ? null : newNo++, text: redactString(row.slice(1)) });
  }
  return result;
}
