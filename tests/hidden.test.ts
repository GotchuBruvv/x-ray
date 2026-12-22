import { expect, it } from "vitest";
import { hideFields, SECRET_FILE, skipped } from "../apps/desktop/electron/hidden.ts";

it("leaves out folders and files that hold keys, in any case", () => {
  for (const n of [".git", ".GIT", "node_modules", ".Xray"]) expect(skipped(n), n).toBe(true);
  for (const n of [".env", ".env.local", ".ENVRC", "secrets.json", "auth.json", "id_rsa", "server.pem", ".aws", ".ssh", "credentials", "terraform.tfstate", "service-account.json", ".npmrc", "tokens.yml"]) expect(SECRET_FILE.test(n), n).toBe(true);
  for (const n of ["README.md", "package.json", "auth.ts", "keyboard.tsx", "environment.ts", "tokenizer.py", "src"]) expect(SECRET_FILE.test(n) || skipped(n), n).toBe(false);
});
it("hides values of passwords and keys, and leaves code readable", () => {
  expect(hideFields('{ "password": "a b", "name": "x" }', "a.json")).toBe('{ "password": "[hidden]", "name": "x" }');
  expect(hideFields("user: ann\npassword: myDatabasePassword\napi_key: abc123", "config.yaml")).toBe("user: ann\npassword: [hidden]\napi_key: [hidden]");
  expect(hideFields("export DB_PASSWORD=hunter2", "run.env")).toBe("export DB_PASSWORD=[hidden]");
  expect(hideFields('const token = "abc";\nconst secret = "cut off', "a.ts")).toBe('const token = "[hidden]";\nconst secret = "[hidden]"');
  expect(hideFields("const token = await read();", "a.ts")).toBe("const token = await read();");
  const start = Date.now(); hideFields("password".repeat(12_000), "a.txt"); expect(Date.now() - start).toBeLessThan(1500);
});
