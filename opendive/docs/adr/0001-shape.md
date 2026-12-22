# 1. The shape of OpenDive

23 December 2026. Where the masterplan and measurements or simplicity disagreed, this is what was chosen.

- **Threads, not Tokio.** UI Automation blocks and belongs to threads. One worker, one thread that listens to Windows, one that reads messages. The stop is an atomic number and waits for nobody.
- **JSON lines over the process's own pipes, not a named pipe or a port.** Only who started OpenDive can speak to it, so there is no address to protect.
- **The app is X-RAY's, not Tauri.** The engine knows nothing of the app around it.
- **Five crates, not fifteen.** Each boundary is one that is really exchanged: platform, planner, protocol. The rest are modules.
- **Recipes in one JSON file, not SQLite.** At most 200 short entries.
- **Lines, not JSON, from models.** `click 7` instead of `{"op":"click","target":7}`. With the same 4B model the median fell from 1064 to about 210 ms, and requests done rose from 12 of 15 to 30 of 30 (a wider list). The grammar for each window also offers only controls that fit.
- **A step is carried out as soon as its line is whole.** Lines are checked one by one, so nothing half written is ever acted on.
- **The quick look trusts Windows' events for 250 ms.** Some old controls change without an event, so an unproven step is looked up in full, and every control is read again right before it is pressed.
