<#
  X-RAY real multi-agent demo (Windows).
  Creates a throwaway project, launches X-RAY with capture on (isolated user-data dir),
  installs the observer-only Claude Code hook in THAT project only, then runs Claude Code,
  Codex (via the X-RAY wrapper) and Antigravity simultaneously on small real tasks.
  Requires: claude, codex, agy on PATH and signed in. Uses your subscriptions for 3 small tasks.

  Usage:  powershell -ExecutionPolicy Bypass -File scripts/live-demo.ps1 [-Work D:\xray-live] [-ShotsDir docs\screenshots]
#>
param(
  [string]$Work = "$env:TEMP\xray-live",
  [string]$ShotsDir = "",
  [int]$StopAfterSec = 0
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$proj = Join-Path $Work "project"
$userData = Join-Path $Work "userdata"
$dataDir = Join-Path $userData "data"
New-Item -ItemType Directory -Force "$proj\src", "$proj\tests", $dataDir | Out-Null

# 1. throwaway project
Set-Content "$proj\package.json" '{ "name": "live-demo", "private": true, "type": "module" }'
Set-Content "$proj\src\math.js" "export function add(a, b) { return a + b; }`nexport function mean(xs) { return xs.reduce(add, 0) / xs.length; }"
Set-Content "$proj\src\format.js" 'export function formatBytes(n) { return n + " B"; }'
Set-Content "$proj\src\server.js" "import http from 'node:http';`nexport function start(port = 0) { const s = http.createServer((_q, r) => r.end('ok')); return new Promise((res) => s.listen(port, '127.0.0.1', () => res(s))); }"
Set-Content "$proj\tests\math.test.js" "import test from 'node:test';`nimport assert from 'node:assert';`nimport { add, mean } from '../src/math.js';`ntest('add', () => assert.equal(add(2, 3), 5));`ntest('mean', () => assert.equal(mean([1, 2, 3]), 2));"
Set-Content "$proj\README.md" "# live-demo`nThrowaway project for X-RAY verification."
if (-not (Test-Path "$proj\.git")) { git -C $proj init -q -b main; git -C $proj add -A; git -C $proj -c user.name=xray -c user.email=xray@localhost commit -q -m init }

# 2. X-RAY settings for this isolated profile: authorize only the throwaway project, capture on launch
$settings = @{ firstRunDone = $true; roots = @($proj); providers = @("claude-code","codex","antigravity","gemini-cli","opencode","cursor","ollama","lmstudio"); retentionDays = 7; retentionMB = 500; launchAtLogin = $false; captureOnLaunch = $true; hookProjects = @($proj); remoteEnabled = $false }
$settings | ConvertTo-Json | Set-Content -Encoding utf8 "$dataDir\settings.json"

# 3. observer-only hook, in the throwaway project only
$hook = (Join-Path $repo "adapters\claude-code\xray-hook.mjs").Replace('\','/')
node --input-type=module -e "const m = await import('file:///$($repo.Replace('\','/'))/packages/engine/src/integrations.ts'); console.log(JSON.stringify(m.installClaudeHook('$($proj.Replace('\','/'))/.claude/settings.local.json', '$hook')))"

# 4. launch X-RAY
Push-Location "$repo\apps\desktop"
pnpm build | Out-Null
$env:XRAY_USER_DATA = $userData
if ($ShotsDir) {
  $sd = (Resolve-Path (Join-Path $repo $ShotsDir)).Path
  $env:XRAY_SHOTS = "45000:$sd\live-1.png,90000:$sd\live-2.png,150000:$sd\live-3.png"
}
$electron = node -e "console.log(require('electron'))"
$app = Start-Process -FilePath $electron -ArgumentList "." -PassThru
Pop-Location
$bridge = Join-Path $dataDir "bridge.json"
for ($i = 0; $i -lt 40 -and -not (Test-Path $bridge); $i++) { Start-Sleep 1 }
Write-Host "X-RAY running (pid $($app.Id)); bridge: $(Get-Content $bridge -Raw | ConvertFrom-Json | Select-Object -ExpandProperty port)"
Start-Sleep 4

# 5. three agents at once
$env:XRAY_DATA_DIR = $dataDir
$agyRules = @("read_file($($proj.Replace('\','/'))/**)","list_dir($($proj.Replace('\','/'))/**)","write_file($($proj.Replace('\','/'))/**)","edit_file($($proj.Replace('\','/'))/**)","run_command(node *)")
('{"permissions":{"allow":[' + (($agyRules | ForEach-Object { '"' + $_ + '"' }) -join ',') + ']}}') | Set-Content -Encoding ascii "$Work\agy-settings.json"
$jobs = @(
  Start-Job -Name claude -ScriptBlock { param($p, $d) $env:XRAY_DATA_DIR = $d; Set-Location $p; claude -p "Add a median(xs) function to src/math.js and a test for it in tests/math.test.js, then run 'node --test tests/' and report the result in one line." --permission-mode acceptEdits --allowedTools "Read,Edit,Write,Glob,Grep,Bash(node --test*)" } -ArgumentList $proj, $dataDir
  Start-Job -Name codex -ScriptBlock { param($p, $d, $r) $env:XRAY_DATA_DIR = $d; Set-Location $p; node "$r\adapters\codex\xray-codex.mjs" exec --skip-git-repo-check --sandbox workspace-write -c approval_policy="never" -C $p "Improve formatBytes in src/format.js to output B/KB/MB/GB with one decimal, add a JSDoc comment above mean() in src/math.js, then run: node --test tests/" } -ArgumentList $proj, $dataDir, $repo
  Start-Job -Name agy -ScriptBlock { param($p, $w) Set-Location $p; agy -p "Add a GET /health route to src/server.js returning JSON {status:'ok'}, add an 'Endpoints' section to README.md documenting it, then run 'node --test tests/'. Only edit files in this folder." --settings "$w\agy-settings.json" --print-timeout 0s } -ArgumentList $proj, $Work
)
$ErrorActionPreference = "Continue"
$jobs | Wait-Job | ForEach-Object { Write-Host "---- $($_.Name)"; Receive-Job $_ 2>$null | Select-Object -Last 3 }
Write-Host "All three agents finished. X-RAY is still running (pid $($app.Id)) - explore Live / Replay / Split."
if ($StopAfterSec -gt 0) { Start-Sleep $StopAfterSec; Stop-Process -Id $app.Id }
