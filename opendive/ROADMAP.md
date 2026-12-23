# Status of OpenDive

The plan is the owner's engineering masterplan of 23 December 2026 (milestones M0 to M7). "Done" means that it runs and was tested on Windows 11.

| | Milestone | State |
|---|---|---|
| M0 | Workspace, typed protocol, made-up screen, tests, `doctor`, `--dry-run`, `bench` | done |
| M1 | Seeing and acting through UI Automation, stop, mark on the screen, proof of each step, practice window | done |
| M2 | Local open model through llama.cpp, connection test, cancelling, held to a grammar; other servers and programs | done |
| M3 | Only what changed is read again, changed areas from the graphics card, text recognition, visual-only targets | done for text. **Missing:** icons and pictures without text |
| M4 | Choice between grammar, recipe and model; learned ways; events for the island | done. **Missing:** a choice between several models by itself, a graph of causes |
| M5 | Takeover by mouse and keys, Esc twice, voice, changing a request while it works, pointing instead of doing | done. **Missing:** a model that hears the voice itself; speech is written down first |
| M6 | macOS and Linux | **not started** |
| M7 | Benchmarks with raw data | done for the practice window. **Missing:** OSWorld 2.1, ScreenSpot, long tasks in real programs, a signed program |

Known limits:

- Tried by hand in Calculator and with the practice window. Other programs are not measured.
- A program that runs as administrator cannot be used.
- Names of controls are matched best in the language they are shown in. The list of risky words covers English, and only a few words of German, Spanish, French and Polish.
- Several screens and mixed scaling are handled in code but were not tested.
