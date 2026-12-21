import { writeFileSync } from "node:fs";
import { generateFixture } from "../packages/engine/src/fixture.ts";

const capture = {
  format: "xray-capture",
  format_version: 1,
  classification: "fixture",
  events: generateFixture(),
};
writeFileSync(new URL("../fixtures/demo-capture.json", import.meta.url), JSON.stringify(capture, null, 2) + "\n");
