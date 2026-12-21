# Whole-computer helper

`xray-monitor.exe` tells the desktop app what the computer is doing. It targets .NET Framework 4.8, which is part of Windows, so users install nothing.

Build it before the desktop app (any .NET SDK 8 or later):

```powershell
dotnet build -c Release native/windows-monitor
```

`build-main.mjs` then writes the SHA-256 of every file into the app, which checks them before it asks for administrator rights.

- `Snapshots.cs` writes one line of JSON a second. The fields are described in `packages/engine/src/monitor.ts`.
- `Trace.cs` adds Windows' activity feed (ETW). It needs administrator rights.
- `Actions.cs` stops, pauses or slows one program and what it started, with the user's own rights only. It refuses programs Windows needs, and X-RAY itself.
