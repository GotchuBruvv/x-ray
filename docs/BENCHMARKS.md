# X-RAY Performance Benchmarks

All measurements below were collected on this machine by running the real `@xray/schema`, `@xray/graph`, and `@xray/engine` code paths (no mocks, no external network calls, temporary local SQLite DBs in `os.tmpdir()`).

## Command

```sh
node scripts/bench.mjs --json
```

Script: [scripts/bench.mjs](../scripts/bench.mjs) (uses Node's synchronous `module.registerHooks` with the workspace `typescript` devDependency to load `@xray/*` TypeScript sources directly on Node v26).

## Machine

| Property | Value |
| --- | --- |
| CPU | 13th Gen Intel(R) Core(TM) i7-13700HX |
| Logical cores | 24 |
| RAM | 15.81 GiB (16,978,403,328 bytes) |
| OS | win32 10.0.26300 (x64) |
| Node.js | v26.8.1 |
| Timestamp (UTC) | `2026-12-21T00:12:18.747Z` |

## Results

### 1. Ingest + validate + redact throughput

Raw NDJSON strings (`generateFixture()` repeated with shifted IDs/timestamps, in-scope file paths, ~10% containing redactable `--token=` and `Bearer` secrets) pushed directly into `Ingestor.push()` with flushing held off (`maxQueue: 20100`).

| Metric | Value |
| --- | --- |
| Events | 20,000 |
| Elapsed | 6,535.16 ms |
| Throughput | **3,060 ev/s** |
| Accepted / Invalid / Scope-rejected | 20,000 / 0 / 0 |

### 2. End-to-end paced pipeline (`Ingestor` → `EventStore` SQLite file → `Timeline.add`)

Default `Ingestor` cadence (`flushMs: 150`, `maxQueue: 20_000`), WAL-mode SQLite file in temp dir.

| Scenario | Sent | Actual Rate | Accepted / Stored | Dropped (overflow) | `push → batch` latency | `push → store+timeline` latency | Batches |
| --- | ---: | ---: | ---: | ---: | --- | --- | ---: |
| Sustained 200 ev/s × 10s | 2,000 | 200.1 ev/s | 2,000 / 2,000 | **0** | p50 **79.54 ms**, p95 **151.24 ms**, p99 156.64 ms, max 174.07 ms | p50 **85.72 ms**, p95 **156.21 ms**, p99 166.36 ms, max 183.19 ms | 64 |
| Burst 1,000 ev/s × 3s | 3,000 | 1,002.2 ev/s | 3,000 / 3,000 | **0** | p50 **76.15 ms**, p95 **152.57 ms**, p99 178.02 ms, max 179.23 ms | p50 **93.01 ms**, p95 **162.27 ms**, p99 195.15 ms, max 197.23 ms | 19 |

> Note: `gapCount` reported by the script (`11` for sustained, `16` for burst) reflects the synthetic `capture.gap` events embedded in `generateFixture()`, **not** queue overflow drops. Actual queue drops (`ing.stats.dropped`) were `0` in both runs.

### 3. SQLite storage growth

Measured on the temporary WAL-mode SQLite databases created by the two paced runs above.

| Scenario | Rows | Size after `PRAGMA wal_checkpoint(TRUNCATE)` | Bytes / event (checkpointed) | Size incl. `-wal`/`-shm` before checkpoint | Bytes / event (with WAL) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Sustained 200 ev/s × 10s | 2,000 | 2,506,752 bytes | **1,253.4 bytes/event** | 6,713,184 bytes | 3,356.6 bytes/event |
| Burst 1,000 ev/s × 3s | 3,000 | 3,715,072 bytes | **1,238.4 bytes/event** | 7,275,704 bytes | 2,425.2 bytes/event |

### 4. Reducer `applyEvent` time

50,000 shifted fixture events applied sequentially to `emptyState()`.

| Metric | Value |
| --- | --- |
| Events | 50,000 |
| Total elapsed | 135.69 ms |
| Time per event | **2.71 µs/event** |
| Effective rate | **368,476 ev/s** |

### 5. `project()` layout time for 400 visible nodes

Graph built with 423 total nodes across 40 directories (`maxNodes: 400`, `collapseThreshold: 1000`), producing **400 visible nodes**, **397 edges**, and `hidden: 23`. Measured over 50 runs after 5 warm-up runs.

| Metric | Value |
| --- | --- |
| Mean | **0.63 ms** |
| p50 | **0.53 ms** |
| p95 | **1.16 ms** |
| p99 / max | 1.82 ms |

### 6. `Timeline.stateAt` seek time at 50k events

50,000 shifted fixture events loaded into `new Timeline(400)` in batches of 500, then 50 deterministic random seeks across `[start, end]`.

| Metric | Value |
| --- | --- |
| Timeline load (50k events, 125 checkpoints) | 11,182.13 ms |
| Mean seek | **0.93 ms** |
| p50 seek | **0.83 ms** |
| p95 seek | **1.67 ms** |
| p99 / max seek | 4.17 ms |

## Observations

- **End-to-end latency is dominated by the 150 ms flush timer:** p50 (~76–80 ms) and p95 (~151–153 ms) match the expected uniform wait of `[0, 150]` ms; processing overhead (SQLite batch transaction + `Timeline.add`) adds ~6 ms p50 at 200 ev/s and ~17 ms p50 at 1,000 ev/s.
- **Headroom:** Single-threaded ingest+validate+redact throughput (3,060 ev/s) comfortably clears the 1,000 ev/s burst target with 0 dropped events.
- **Bottleneck worth knowing:** `Timeline` loading 50k events took 11.18 s even though `applyEvent` over the same 50k events took 135.69 ms, because `cloneState()` copies the full growing `seen` `Set` (and maps) at every checkpoint (`checkpointEvery = 400`). Random seeks themselves stay sub-millisecond (p50 0.83 ms).

## Update 2026-12-21 (incremental out-of-order rebuild)

After `Timeline.add` was changed to rebuild only from the last checkpoint before the earliest newly inserted event (instead of from scratch), the same `node scripts/bench.mjs --json` run on the same machine measured: **Timeline load (50k events) 1,835 ms** (was 7,790 ms on main immediately before), `stateAt` p50 0.52 ms / p95 1.29 ms, reducer 2.41 µs/event.

## App frame times, 2026-12-21

Measured in the real desktop window (1560×960, about 165 Hz display) over 3 seconds per row, with a synthetic recording of 50,112 events. Median / 95th percentile time between frames:

| View | Before | After |
|---|---|---|
| Replay at 20× | 72 / 161 ms | 6 / 11 ms |
| Replay at 1× | 67 / 128 ms | 6 / 6 ms |
| Files, while replaying | 22 / 22 ms | 6 / 6 ms |
| Network & tools, while replaying | 17 / 23 ms | 6 / 6 ms |

The app no longer rescans every event or redraws the whole timeline on each frame. This recording repeats the same 47 graph nodes, so it tests event volume, not a graph with many different nodes. To repeat: `XRAY_AUTO="...;play:20;perf:label"` in a development build.

## OpenDive and the tasks of the Skydive videos, 2026-12-26

Skydive is OpenAI's voice control for the computer. We cannot run it here, so nobody has measured both on the same page. What follows is OpenDive alone, on test pages of our own that copy what people do in the videos about Skydive, next to what OpenAI and others published.

Claude Sonnet at low effort, one laptop with Windows 11, 1 to 6 runs per task. To repeat: `node scripts/dive-bench.mjs <deskdive.exe> claude-code sonnet low <task>`. The time runs from the end of the request until the page has what was asked for.

| Task | alpha.23 | Before |
|---|---|---|
| First step after the request | 1.1 to 1.8 s, up to 3.4 s for a drawing | 1.1 to 1.9 s |
| First step after the last word, when it already thinks while you speak | 1.0 to 1.1 s (1.8 to 2.6 s without) | not there |
| A form on two pages, 14 steps | 3.6 to 5.2 s | 4.0 s |
| Edit a video: set the time, cut, set a value, export | 2.1 to 3.9 s | not measured |
| Eight people get a job; "and switch on dark mode" in the middle | 4.1 to 5.3 s; dark mode about 2 to 3 s after the words | not measured |
| A flight, no, a bus, no, pay with points | 5.8 to 5.9 s | not measured |
| Six files dragged into three folders | 3.4 s | 11.1 to 12.1 s |
| A mail with a haiku, underlined, another font, sent | 12.6 to 14.7 s | not measured |
| Draw a clock that shows three | 10 to 12 s, with circle, numbers and hands | after 70 s only a part of it |
| "Press the button whenever the lamp is green", six times | 1.1 to 1.5 s after each change, none missed, none wrong | 2.3 to 5.0 s, some missed |
| The game 2048 with one word per move | 0.18 to 0.23 s per word | not measured |
| 2048 on its own | 33 to 41 moves in 20 s | not measured |
| Clicking a moving target | 225 hits a minute | 207 to 219 |

What went wrong in these runs: once in nine the video was not finished, for a reason we did not find. Another time it took 19 s, because the AI pressed Enter in a field that OpenDive does not know, and that waits for Confirm. Since then it is told to leave such a field with Tab. In one of the runs of the clock the numbers were one place off (after 7.7 s, not counted above). OpenDive saw that, loaded the page again to begin anew, and got stuck on an empty page. The test only counts that something was drawn, so we looked at the pictures. When two of our tests ran at the same time, they disturbed each other; those runs do not count.

**What is known of Skydive.** OpenAI names 17 and 26 times the speed of its earlier computer use, more than 300 clicks a minute at its fastest, and about 2 instead of 11 minutes for a task of OSWorld 2.1. Its demo clip shows 12, 210 and 322 clicks a minute (corrected on 2026-12-27: we had written that others measured these). The sources are [below](#opendives-engine-alone-beside-what-others-publish-2026-12-27). OpenDive has not run OSWorld, and its clicks on the moving target follow a colour on this computer without asking the AI. **So: at single steps OpenDive is in the same range. For long tasks nobody knows, and Skydive hears your voice directly, which saves the step of writing it down.**

Other models with OpenDive: `claude-haiku` was not faster and did not finish the form. Codex with its usual model took 6.0 s for the form.

## OpenDive's engine alone, beside what others publish, 2026-12-27

OpenDive can now wait for a place on the screen by itself: the AI writes one line, such as "when this place is green, click there", and the engine looks and clicks without asking the AI again. `scripts/dive-bench.mjs` measures that and the rest of the engine without any AI or account, on a page that covers the whole screen:

```sh
node scripts/dive-bench.mjs <deskdive.exe> engine reaction docs/opendive-bench.json   # then: changes, fields, moving, stop
```

It begins only when nobody has touched the computer for a minute, prints the numbers and writes them as JSON. Each part takes under a minute.

**The parts that move the mouse have not been run yet.** The script demands a single screen that its page covers completely, so that no click of a test can reach another window, and three screens are connected to the computer we build on. "Not measured" below means exactly that.

| What | OpenDive | What others publish | Where that comes from, and how it was measured |
|---|---|---|---|
| From a change on the screen to the click | With the new line, without the AI in between: **not measured yet**. Asking the AI each time: 1.1 to 1.5 s (six rounds, Claude Sonnet, 2026-12-26) | Skydive: 502 ms | A test by Christian Sparks in which a grey dot turns green, on the "Fast" setting and not the fastest. We only have it [from a news report](https://finance.biggo.com/news/02daac63-9f31-4449-aeec-262ff6de9688), not from the author |
| | | People: 273 ms (median) | [Human Benchmark](https://humanbenchmark.com/tests/reactiontime): visitors of a website click when a colour changes. Their screens and mice are part of the time |
| Clicks a minute on a target that moves | 225 (20 s, on 2026-12-26). The AI starts it once, then the engine follows the colour | Skydive: over 300 at its fastest | OpenAI's Hanson Wang, [in TechCrunch](https://techcrunch.com/2026/12/14/openais-skydive-offers-high-speed-voice-controlled-computer-use/). A test of OpenAI's own; the model itself looks each time |
| | | 12, 210 and 322 | Shown in OpenAI's demo clip, [as this article reports](https://www.ayautomate.com/blog/openai-skydive). We did not see which setting is which. Nobody else measured these |
| Clicks a minute on four fields, one after the other | **not measured yet** | nothing found | |
| From Stop to the last event of mouse or keys | **not measured yet** | nothing found | |
| How often it looks while it waits | 65 times a second at one place, 33 at four places | nothing found that can be compared | One second each on 2026-12-27, with a slower test build of the engine, while the computer was in use. The clicks went to a made-up desktop: `cargo test --lib -- --ignored --nocapture looks_at_the_real_screen` |

**What this table does not say.** The tests are different: other pages, other computers, other settings. Nobody has run OpenDive and Skydive side by side on the same computer, so nobody knows which one is faster, and we do not claim that OpenDive is.

**Where OpenDive is slower.** Whenever the AI has to look first, OpenDive takes 1.1 to 1.5 seconds, and Skydive about half a second in the test above. On the moving target it makes fewer clicks a minute than OpenAI names for Skydive's fastest setting, and that although it follows only a colour. The new line helps only when it is known beforehand what will change and where to click. It understands nothing of what it sees.

**2048 is left out.** The new line can only click, and the game needs a decision for each move. A script that presses the arrows blindly would measure the script and not OpenDive. With the AI, OpenDive made 33 to 41 moves in 20 s (see above), but we did not count points. A score of 3,552 points for the open project [Freefall](https://github.com/walidboulanouar/freefall) against 1,556 for Skydive in 30 s is going around as its author's own. We did not find it in the project's README or its list of measurements on 2026-12-27, so it is not in the table.

## Speech to text, 2026-12-26

Words that were wrong, in percent, on the same recordings (75 for the first two rows of the new model, otherwise 40). On this computer, without a graphics card. To repeat: `scripts/speech-bench.mjs`.

| Recordings | Cohere Transcribe 2.0 Nano (new, English) | Parakeet v3 (before) |
|---|---|---|
| English with an Indian accent | 14.6 (18.8 with 40) | 20.8 with 40 |
| Commands to a computer | 5.1 (7.0 with 40) | 8.5 with 40 |
| Read books (LibriSpeech) | 4.2 | 4.7 |
| Read news (FLEURS, English) | 3.6 | 5.0 |
| Time for a command of 2 seconds | about 100 ms | about 135 ms |

A larger multilingual model that writes while you speak (Nemotron) was right more often in Hindi, but got 38 % of the words wrong with an Indian accent in English, and took 0.5 s. So English has the new model, and other languages keep theirs.

### Languages of India, 2026-12-26

Measured with the app's own speech process, set to the region India. The Hindi requests were spoken by a computer voice; the mixed Hindi-English and the Indian English ones are recordings of people.

- Five spoken Hindi requests, such as "यूट्यूब पर केसरिया गाना चलाओ": all right, word for word. Sent from the phone page through a made-up microphone the same sentence was right twice, once with the name spelled "केस्रिया".
- English with an Indian accent: mostly without the large model. Tamil, Bengali and Marathi are usable. Telugu was once taken for English.
- "Play Channa Mereya" becomes "Play Channamedia" in the English model. The larger one hears "चन्ना मेरिया", and OpenDive's AI gets both.
- Time after you stop speaking: 0.15 to 0.27 s when the first model is sure, about 1.8 s when the large one listens too, 3.8 s at most.

**Compared with Skydive:** OpenAI published neither a word error rate nor a time for Skydive's hearing. GPT-6.1 Terra hears the sound itself and writes nothing down first. That comparison cannot be made honestly from here.
