# X-RAY Windows collector

Build on Windows 10 or 11 with the .NET 8 SDK. From this directory in PowerShell, use your SDK location.

```powershell
$dotnet = 'D:\xray-tools\dotnet\dotnet.exe'
& $dotnet build
& $dotnet test
$app = '.\XRay.Collector\bin\Debug\net8.0-windows\xray-collector.dll'
& $dotnet $app --mode poll --roots "$PWD" --duration 30
& $dotnet $app --mode etw --roots "$PWD" --pid-filter "$PID"
```

The build also produces `xray-collector.exe` for systems with a discoverable .NET 8 runtime. Quote semicolon-separated existing directories. The optional comma-separated PID list selects individual PIDs, including any later reuse. Events without a PID, including watcher changes and status, pass through. Roots restrict file events only.

Keep stdin open. Send `{"cmd":"stop"}` followed by a newline, close stdin, press Ctrl+C or supply a positive integer duration in seconds. Consume stdout continuously. Each flushed UTF-8 line follows [schema v1](../../docs/EVENT_SCHEMA.md). Diagnostics use stderr. Exit codes are 0 for normal stop, 1 for runtime failure, 2 for usage errors and 3 for missing elevation.

## Poll mode

The initial snapshot reports visible processes and established TCP connections as starts and connects. Subsequent one-second snapshots report changes. Process keys combine machine name, PID and UTC creation time in milliseconds. Parent lookup uses NtQueryInformationProcess. Access restrictions and races can hide processes or parents. Short-lived activity may fall between samples. A close means an established connection disappeared from the table. TCP byte totals are unavailable.

FileSystemWatcher reports creates, changes, renames and deletes recursively. **Poll mode cannot see file reads or identify the process that changed a file.** Notifications can repeat, merge or overflow. Watcher errors produce capture.gap.

Every two seconds identified processes with a previous measurement produce resource.sample. The v1 envelope stores working set in operation.bytes and CPU percentage across available logical processors in operation.detail as `cpu_percent=12.34`. New processes need a baseline before their first measurement.

## ETW mode

Run elevated for kernel process, file I/O and TCP events. Without elevation, the collector emits one adapter.status error and exits with 3. Choose poll explicitly for fallback. TraceEvent uses a dedicated XRay-Collector-<pid> session with restart disabled. Normal cancellation, exceptions and managed process exit trigger cleanup. A forced kill can bypass managed cleanup.

File operations indicate observed requests. Create-capable opens can refer to existing files. Rename events can have only one resolved path. Unresolved or out-of-root paths are dropped. TCP byte events report individual sends and receives. Slow consumers and kernel buffer loss can cause gaps.

## Attribution and privacy

Image names identify providers heuristically. Descendants inherit probable attribution. Unknown providers remain null. Neither image names nor parentage prove which agent initiated an action. Paths are normalized lexically, including parent segments. Use trusted roots because junctions and symbolic links are not resolved. File names, machine name and endpoint addresses are visible in output. The collector omits command lines, environment values, file contents and network payloads. Detail strings pass through pattern-based secret redaction.
