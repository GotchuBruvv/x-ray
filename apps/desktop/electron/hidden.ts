// What the IDE view and a phone never get to see of a project.
const SKIP_NAMES = new Set([".git", "node_modules", ".xray", "dist", "dist-electron", ".ds_store"]);
export const skipped = (name: string) => SKIP_NAMES.has(name.toLowerCase());
export const SECRET_FILE = /(^\.env|^\.?(npmrc|netrc|pypirc|pgpass|htpasswd|git-credentials|dockercfg)$|^\.(ssh|aws|azure|gnupg|kube|docker)$|\.(pem|key|p8|p12|pfx|ppk|jks|keystore|kdbx?|tfstate|tfvars|sqlite\d*|db)$|^id_(rsa|dsa|ed25519|ecdsa)|credential|secret|^(auth|tokens?|service[-_]?account.*)\.(json|ya?ml|toml|txt|ini)$)/i;
/** Passwords and keys written as a field, in JSON, YAML or code. A phone does not need them to read a file. */
const FIELD = "(?:pass(?:word|wd|phrase)?|pwd|secret|token|credential|(?:api|private|access|client|signing|encryption)[-_]?(?:key|secret))s?";
export const hideFields = (t: string, name: string) => {
  const quoted = t.replace(new RegExp(`(${FIELD}["']?\\s*[:=]\\s*)(["'])(?:(?!\\2)[^\\\\\\n]|\\\\.)+(?:\\2|(?=\\n|$))`, "gi"), "$1$2[hidden]$2");
  // settings files write values without quotes; in code that would hide every variable
  return /\.(ya?ml|toml|ini|cfg|conf|config|properties|env|txt|md|json5?|xml)$|^[^.]+$|^\./i.test(name) ? quoted.replace(new RegExp(`^([^\\n]*?${FIELD}["']?[ \\t]*[:=][ \\t]*)(?!["'\\[{|>]|\\s)[^\\n]+$`, "gim"), "$1[hidden]") : quoted;
};
