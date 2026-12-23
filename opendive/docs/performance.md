# How fast OpenDive is

Measured on 23 December 2026 on a laptop with an RTX 4060 (8 GB, others using about half of it), 16 GB of memory and Windows 11, with other programs open. Release build. Raw data: [benchmarks](benchmarks). Run them yourself with `opendive bench micro | clicks | tasks [--model FILE.json]`.

**The practice window is ours.** It is small and regular, and real programs are slower and messier: reading an editor with 328 controls took 84 ms, Calculator with 53 took 25 to 80 ms.

## From "the button is there" to "it was pressed"

A window shows a button with a new name at a random place. The window itself notes, on a clock that all programs share, when it was shown and when it was pressed.

| Way | Median | 95% within | Missed |
|---|---|---|---|
| The usual way: picture of the window, vision model, click at the place it names | 659 ms | 694 ms | 2 of 15 |
| OpenDive, **the same model** deciding from the list of controls | 57 ms | 57 ms | 0 of 20 |
| OpenDive, from pixels alone, no model | 24 ms | 43 ms | 0 of 30 |
| OpenDive, through the controls, no model | 3.9 ms | 6.1 ms | 0 of 30 |

The model is Qwen3-VL 2B (Q4) in llama.cpp with CUDA, warm. **The fair comparison is the second row: 11.6 times faster with the same model.** The last two rows are about 27 and 167 times faster, because a named button needs no model at all. The usual way was written by us too; others may do it better.

## Whole requests

Judged by the state that the practice window reports, not by OpenDive.

| | Done | Median | Model calls |
|---|---|---|---|
| Plain requests, no model | 21 of 21 | 39 ms | 0 |
| Free requests, Qwen3-VL 4B (Q4) | 30 of 30 | 211 ms | 33 |
| The same again, learned | 30 of 30 | 158 ms | 10 |
| Free requests, Claude Sonnet, low effort (subscription) | 20 of 20 | 0.85 s | 19 |
| Free requests, Claude Haiku, low effort (subscription) | 15 of 20 | 1.4 to 1.7 s | 34 |

Ten free requests, three times each (twice with Claude), such as "put milk in the notes and make sure it saves automatically". The prompts were improved while looking at these requests, so expect less with others. Qwen3-VL **2B did only 3 of 15** in an earlier version and is not offered.

A real program: "open Calculator then press 7" took 0.75 to 0.82 seconds in the last three runs, nearly all of it Calculator starting. "Open Notepad" took 0.57.

**Subscriptions** answer over the internet. One small question took Claude 1.6 to 2.1 seconds from a cold start and under a second when it was started ahead, OpenCode with a free model 3.9, Codex 4.6 and Gemini through Antigravity 8.1.

## Single parts (median, 95% within)

| | |
|---|---|
| Look at the window again when little changed | 1.0 ms, 1.6 ms |
| Find the control, check the rules | under 0.02 ms |
| Press it | 0.5 ms, 0.7 ms |
| Press until the change is proven | 15 ms, 17 ms |
| Read the text in a changed area | 10 ms, 11 ms |
| Stop until nothing passes any more | under 0.01 ms, 0.01 ms |

## And Skydive?

[OpenAI's page](https://openai.com/index/meet-skydive/) of 14 December 2026 gives two results. It gives no time in milliseconds.

| Skydive reports | OpenDive |
|---|---|
| Sees and clicks 17 times faster (26 times on its fastest tier) than the same model with ChatGPT's earlier computer use | The same kind of comparison, against our own usual way on our own laptop: 11.6 times with the same model deciding, about 27 times from pixels and 167 times through controls without a model. Another baseline, another model and other hardware, so **the factors cannot be ranked against each other.** |
| About 2 minutes for a task of OSWorld 2.1 instead of 11, with similar success | **Not measured.** OpenDive has not run OSWorld. |

Skydive is driven by a frontier model and understands far more than a 4B model on a laptop. OpenDive runs on your own computer, with a model you choose, and is quick where a program describes its controls.

## Since then (24 December 2026)

The numbers above were taken before OpenDive got more actions, which made the text a model reads longer. After that change the free requests were run once more with Claude Sonnet at low effort, one time each: all of them were done. The times were not measured again.

Speech, in X-RAY: 0.56 to 0.86 seconds from the last sound to the start of the request, over seven runs with a computer voice through a made-up microphone. A real room was not measured.
