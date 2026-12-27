import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { listFilms, withFilms } from "../packages/engine/src/films.ts";

const dirs: string[] = [];
function project() {
  const root = mkdtempSync(join(tmpdir(), "films-"));
  dirs.push(root);
  return root;
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function video(root: string, path: string) {
  const dir = join(root, path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "cut.MP4"), "");
  return dir;
}

it("uses the configured folder, ignores drafts and links, and reports missing files", () => {
  const root = project();
  expect(listFilms(root)).toEqual([]);
  mkdirSync(join(root, ".xray/content"), { recursive: true });
  writeFileSync(join(root, ".xray/content/settings.json"), '{"films":"clips"}');
  const dir = video(root, "clips/shorts/test-one");
  writeFileSync(join(dir, "title-and-description.txt"), "TITLE\r\nMy film\r\nDESCRIPTION");
  writeFileSync(join(dir, "script.txt"), "");
  for (const path of ["_work/a", ".hidden/a", "shorts/_draft", "shorts/.draft"]) video(root, "clips/" + path);
  symlinkSync(dir, join(root, "clips/shorts/link"), "junction");
  mkdirSync(join(root, "clips/shorts/empty"));
  expect(listFilms(root)).toEqual([{ kind: "shorts", name: "test-one", title: "My film", file: "clips/shorts/test-one/cut.MP4", missing: ["thumbnail", "captions"], at: expect.any(Number) }]);
  writeFileSync(join(dir, "title-and-description.txt"), " ".repeat(65536) + "TITLE\nToo far");
  expect(listFilms(root)[0].title).toBe("Test one");
});
it("does not descend into linked roots or kinds", () => {
  const root = project(), other = project();
  video(other, "videos/shorts/test");
  symlinkSync(join(other, "videos"), join(root, "videos"), "junction");
  expect(listFilms(root)).toEqual([]);
  const third = project();
  mkdirSync(join(third, "videos"));
  symlinkSync(join(other, "videos/shorts"), join(third, "videos/link"), "junction");
  expect(listFilms(third)).toEqual([]);
});
it("merges paths without losing saved data or duplicating a matched film", () => {
  const root = project();
  for (const kind of ["shorts", "videos-16x9", "behind-tech", "my-series"]) video(root, "videos/" + kind + "/example");
  const films = listFilms(root), board = withFilms(null, films.slice(0, 1));
  expect(board.platforms.map(p => p.name)).toEqual(["YouTube", "Instagram", "X", "Reddit"]);
  Object.assign(board.items[0], { file: films[0].file.toUpperCase().replaceAll("/", "\\"), title: "Saved", kind: "Old" });
  const merged = withFilms(board, films);
  expect(merged.items.map(i => i.kind).sort()).toEqual(["Behind Tech", "My series", "Short", "Video 16:9"]);
  expect(merged.items[0].title).toBe("Saved");
  expect(board.items[0].kind).toBe("Old");
});
