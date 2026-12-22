# How fast OpenDive is

Measured on 23 December 2026 on a laptop with an RTX 4060 (8 GB, others using about half of it), 16 GB of memory and Windows 11, with other programs open. Release build. Raw data: [benchmarks](benchmarks). Run them yourself with `opendive bench micro | clicks | tasks [--model FILE.json]`.

**The practice window is ours.** It is small and regular, and real programs are slower and messier: reading an editor with 328 controls took 84 ms, Calculator with 53 took 25 to 80 ms.

## From "the button is there" to "it was pressed"

A window shows a button with a new name at a random place. The window itself notes, on a clock that all programs share, when it was shown and when it was pressed.

| Way | Median | 95% within | Missed |
|---|---|---|---|
| The usual way: picture of the window, vision model, click at the place it names | 633 ms | 682 ms | 4 of 15 |
| OpenDive, **the same model** deciding from the list of controls | 233 ms | 234 ms | 0 of 20 |
| OpenDive, from pixels alone, no model | 26 ms | 39 ms | 0 of 30 |
| OpenDive, through the controls, no model | 2.6 ms | 3.6 ms | 0 of 30 |

The model is Qwen3-VL 2B (Q4) in llama.cpp with CUDA, warm. **The fair comparison is the second row: 2.7 times faster with the same model.** The last two rows are about 25 and 245 times faster, because a named button needs no model at all. The usual way was written by us too; others may do it better.

## Whole requests

Judged by the state that the practice window reports, not by OpenDive.

| | Done | Median | Model calls |
|---|---|---|---|
| Plain requests, no model | 21 of 21 | 39 to 49 ms | 0 |
| Free requests, Qwen3-VL 4B (Q4) | 30 of 30 | 258 ms | 33 |
| The same again, learned | 30 of 30 | 145 ms | 10 |

Ten free requests, three times each, such as "put milk in the notes and make sure it saves automatically". The prompts were improved while looking at these requests, so expect less with others. Qwen3-VL **2B did only 3 of 15** in an earlier version and is not offered.

A real program: "open Calculator then press 7" took 0.88 to 1.02 seconds in four runs, of which Calculator needed about 0.85.

## Single parts (median, 95% within)

| | |
|---|---|
| Look at the window again when little changed | 1.1 ms, 1.5 ms |
| Find the control, check the rules | under 0.02 ms |
| Press it | 0.5 ms, 1.1 ms |
| Press until the change is proven | 15 ms, 17 ms |
| Read the text in a changed area | 10 ms, 13 ms |
| Stop until nothing passes any more | under 0.01 ms, 0.01 ms |

## And Skydive?

[OpenAI's page](https://openai.com/index/meet-skydive/) of 14 December 2026 gives two results. It gives no time in milliseconds.

| Skydive reports | OpenDive |
|---|---|
| Sees and clicks 17 times faster (26 times on its fastest tier) than the same model with ChatGPT's earlier computer use | The same kind of comparison, against our own usual way on our own laptop: 2.7 times with the same model deciding, about 25 times from pixels and 245 times through controls without a model. Another baseline, another model and other hardware, so **the factors cannot be ranked against each other.** |
| About 2 minutes for a task of OSWorld 2.1 instead of 11, with similar success | **Not measured.** OpenDive has not run OSWorld. |

Skydive is driven by a frontier model and understands far more than a 4B model on a laptop. OpenDive runs on your own computer, with a model you choose, and is quick where a program describes its controls.
