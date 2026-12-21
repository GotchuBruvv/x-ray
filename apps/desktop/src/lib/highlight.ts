import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import css from "highlight.js/lib/languages/css";
import xml from "highlight.js/lib/languages/xml";
import markdown from "highlight.js/lib/languages/markdown";
import python from "highlight.js/lib/languages/python";
import csharp from "highlight.js/lib/languages/csharp";
import rust from "highlight.js/lib/languages/rust";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import bash from "highlight.js/lib/languages/bash";
import powershell from "highlight.js/lib/languages/powershell";
import yaml from "highlight.js/lib/languages/yaml";
import ini from "highlight.js/lib/languages/ini";
import sql from "highlight.js/lib/languages/sql";

const grammars = { typescript, javascript, json, css, xml, markdown, python, csharp, rust, go, java, bash, powershell, yaml, ini, sql };
for (const [key, grammar] of Object.entries(grammars)) hljs.registerLanguage(key, grammar);

/** Only highlight.js produces markup. Null means render a React text node. */
export function highlight(source: string, language: string, size: number): string | null {
  if (!Object.hasOwn(grammars, language) || size > 100_000 || source.length > 100_000) return null;
  return hljs.highlight(source, { language, ignoreIllegals: true }).value;
}
