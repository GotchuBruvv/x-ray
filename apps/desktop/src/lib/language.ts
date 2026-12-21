const languages: Record<string, [string, string]> = {};
function add(ext: string, label: string, grammar: string) {
  for (const key of ext.split(" ")) languages[key] = [label, grammar];
}

add("ts mts cts", "TypeScript", "typescript");
add("tsx", "TSX", "typescript");
add("js mjs cjs", "JavaScript", "javascript");
add("jsx", "JSX", "javascript");
add("json jsonc", "JSON", "json");
add("css", "CSS", "css");
add("html htm", "HTML", "xml");
add("md markdown", "Markdown", "markdown");
add("py pyw", "Python", "python");
add("cs", "C#", "csharp");
add("rs", "Rust", "rust");
add("go", "Go", "go");
add("java", "Java", "java");
add("sh bash zsh", "Shell", "bash");
add("ps1 psm1 psd1", "PowerShell", "powershell");
add("yaml yml", "YAML", "yaml");
add("toml", "TOML", "ini");
add("sql", "SQL", "sql");

export function fileLanguage(path: string) {
  const key = path.split(".").at(-1)!.toLowerCase();
  return Object.hasOwn(languages, key) ? languages[key] : ["Plain text", ""];
}
