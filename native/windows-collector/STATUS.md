# Windows collector status

Tested on Windows x64 with the user-local .NET SDK 8.0.428. The official installer used a local feed containing Microsoft's SHA-512-verified SDK archive. NuGet restore used a local package source because Windows HTTPS failed in this environment.

`dotnet test` completed successfully from this directory.

```text
Passed!  - Failed:     0, Passed:    18, Skipped:     0, Total:    18, Duration: 10 s - XRay.Collector.Tests.dll (net8.0)
```

- Both IPv4 and IPv6 poll integration runs observed a cmd child with the expected parent PID, matching start and exit keys, file create/write/rename/delete, and loopback connect/close. The collector exited cleanly on a stop command and stdin EOF.
- Unit tests covered envelope fields, provider names, inherited attribution, simulated PID reuse, traversal filtering, secret redaction and resource measurements using a simulated provider identity.
- The non-elevated ETW test verified a single permission_required error and exit code 3. Elevated kernel capture, endpoint direction, file mapping and live session cleanup remain unverified. Ctrl+C and forced termination were not exercised.

Poll cannot attribute watcher events or see reads. Sampling can miss short-lived activity and inaccessible processes. File notifications may repeat. Root checks are lexical. See [README](README.md) for details.
