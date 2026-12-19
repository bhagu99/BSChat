# Measurements

Only numbers measured on a real device are listed here. Device: OnePlus 6T McLaren (Snapdragon 845, 10 GB RAM), running H3 Linux from RAM, on 2026-12-19 unless stated. All phone runs are under the thermal guard (`h3-guard`, pauses the job at 85 °C).

Three kinds of evidence exist in this project and are kept apart:
- **Phone**: this file.
- **CI**: the tests in `apps/server/test`. They use a stand-in for the model server and say nothing about inference.
- **Simulated or estimated**: never in this file. Estimates in other documents are labelled as estimates.

## Text model on CPU and on the GPU

llama.cpp release b13467, Qwen3 0.6B Q4_K_M, 4 threads, same prompts, seed and settings (`h3-llm-check`), 48 tokens.

| | CPU | Vulkan (Adreno 630, all layers) |
|---|---|---|
| Generation | 12.0 to 16.2 tokens/s | 1.86 to 1.87 tokens/s |
| First prompt (7 tokens) | 0.18 s | 19.6 to 23.1 s |
| Greedy output, prompt A | reference | identical to CPU |
| Greedy output, prompt B | reference | same for about 20 tokens, then different |
| Repeatable on the same backend | yes | yes |
| Sustained (`llama-bench`, 512-token prompt) | 18.3 prompt, 11.7 generated tokens/s | not finished: stopped after about 40 minutes without a result |

The GPU path needs an experimental Mesa patch and a kernel change that are not in H3 Linux's main branch. With them, the GPU is about seven times slower than the CPU for this model. **BSChat therefore runs chat models on the CPU on this phone.**

## Qwen3 sizes on the CPU

`llama-bench` from llama.cpp b13467, Q4_K_M files, 4 threads, 128-token prompt and 64 generated tokens, 2 repetitions, under the thermal guard (169 pauses over the three runs). Checksums of the files were verified on the phone.

| Model | File size | Prompt tokens/s | Generated tokens/s |
|---|---|---|---|
| Qwen3 0.6B | 0.40 GB | 20.7 ± 0.1 | 11.2 ± 0.05 |
| Qwen3 1.7B | 1.11 GB | 6.6 ± 0.3 | 4.3 ± 0.2 |
| Qwen3 4B | 2.50 GB | 2.5 ± 0.04 | 1.9 ± 0.05 |

At 4B a 200-token answer takes about 1 minute 45 seconds, after roughly 40 seconds per 100 tokens of prompt. Peak memory was not recorded in these runs.

## Chat models on the GPU, by size

Same prompt and settings on both backends (`llama-completion`, 48 tokens, greedy, 4 threads; GPU with all layers offloaded, experimental driver). One run each.

| Model | CPU generated tokens/s | GPU generated tokens/s | CPU, 7-token prompt | GPU, 7-token prompt |
|---|---|---|---|---|
| Qwen3 0.6B | 12.0 to 16.2 | 1.9 | 0.18 s | 19.6 to 23.1 s |
| Qwen3 1.7B | 5.2 | 0.89 | 2.8 s | 51.7 s |
| Qwen3 4B | 2.0 | 0.43 | 5.2 s | 121 s |

The GPU is 5 to 7 times slower at every size, and its first answer waits much longer. A larger model does not close the gap.

## BSChat on the phone, end to end

`apps/server` on Node.js 24.24.0 (official linux-arm64 build, on `/data`), `llama-server` from H3 Linux CI run 50481024100 under the thermal guard, CPU, 4 threads, context 4096. Requests sent to the API over USB networking.

| Measurement | Result |
|---|---|
| Qwen3 1.7B, first answer including model load | first token after 5.0 s |
| Qwen3 1.7B, model already loaded | first token after 0.7 s |
| Qwen3 0.6B, first answer including the switch from 1.7B | first token after 2.7 s |
| Short answers, generation speed reported by `llama-server` | 0.6B: 10.0, 1.7B: 5.2 to 9.1, 4B: 2.4 tokens/s |
| Switch to a model and get a short answer, whole request | 0.6B: 4.1 s, 1.7B: 5.4 s, 4B: 12.4 s |
| Model switching | one model process at a time, confirmed in the process list |
| Peak memory of the model process | 0.6B: 0.92 GB, 1.7B: 1.61 GB |
| Memory of the BSChat server process | 0.12 GB |

These are short answers on a cool phone; sustained speeds are the `llama-bench` figures above. The interface was served by the phone and loaded from a PC; it has not been used by hand with a real model yet, and nothing is shown on the phone's own screen.

## Stable Diffusion 1.5 (512×512, 20 steps)

| | CPU | GPU sampling + CPU decode |
|---|---|---|
| Total | 7,200 s | 2,677 s |
| Sampling | 6,488 s | 1,943 s |
| Decode | 708 s | 729 s |

For image generation the GPU is 2.7 times faster overall. The decode cannot run on this GPU.

## Matrix multiply (`test-backend-ops perf`)

| Case | GPU | CPU, 4 threads |
|---|---|---|
| f16 weights, batched (2048×512, k=64) | 36.5 GFLOPS | 3.9 GFLOPS |
| q4_0 weights, single vector (4096, k=14336) | 4.9 GFLOPS | 15.4 GFLOPS |
| q4_K weights, single vector | 8.2 GFLOPS | 6.4 GFLOPS |

## Hardware facts found by measurement

- The Kryo 385 cores have no dot-product instructions; binaries must be built without them.
- The Vulkan driver reports one 4 GiB heap and a 128 MiB limit per storage buffer.
- The phone charges under H3 Linux (81% to 100% on a PC USB port).
- Storage: 170 MB/s sequential read, about 21,000 random 4 KiB reads per second.

## Not measured yet

Qwen3 8B, the coding and reasoning models, peak memory of the 4B model, battery drain per answer, everything about voice, vision and documents.

## On the phone's own screen (2026-12-19, OnePlus 6T, physical device)

Screen layer from `os/kiosk` (Alpine 3.25.1, sway, wvkbd, Chromium; CI runs
50486842501 and 50490064269), software rendering, H3 Linux experimental image
underneath. Checked with screenshots taken on the device by `kiosk shot`;
touch input was used by the owner, not measured.

| What | Result |
|---|---|
| Screen layer on storage | 886 MB |
| BSChat opens on the panel (1080×2340, scale 3) and reaches the server on localhost without a key | yes |
| Qwen3 0.6B, reasoning off, first visible text (model loaded) | 0.14 s |
| Qwen3 0.6B, reasoning off, whole answer (60 chunks) | 10.2 s |
| Qwen3 0.6B, reasoning on, first visible text | 14.0 s |
| Qwen3 0.6B, reasoning on, whole answer | 20.3 s |

One request made while a GPU test kept a CPU core near 79 °C took 21 s to
start and 130 s in all: the thermal guard had paused the model process (pause
at 85 °C, resume below 75 °C). The interface now says so while it happens.

GPU drawing of the screen (`BSCHAT_RENDERER=gles2 BSCHAT_BROWSER_GPU=1`),
same day: sway and Chromium's GPU process both hold `/dev/dri/renderD128`
open and have Mesa's `libgallium-26.3.1.so` loaded, no EGL errors, no GPU
messages in the kernel log, and the screenshot is correct. Frame rate and
smoothness were not measured. Software drawing remains the default.

Not verified: start at boot, audio, camera, Bluetooth.

## Eleven more chat models, first run (2026-12-19, OnePlus 6T, physical device)

Through BSChat's API on the phone, CPU, 4 threads, under the thermal guard,
question "What is India? Answer in two sentences.", at most 120 tokens,
reasoning off. "Start" includes loading the model. The owner was using the
phone during the run and requests collided (fixed afterwards by answering one
request at a time), so treat these as a first reading, not a clean benchmark.
The hottest sensor read 78 to 95 °C at the end of each answer.

| Model | Start (s) | Tokens/s | Result |
|---|---|---|---|
| Qwen2.5 Coder 0.5B | 3.7 | 25.0 | answered (14 tokens; factually wrong) |
| Gemma 3 1B | 5.5 | 6.8 | answered |
| Qwen2.5 Coder 1.5B | 13.3 | 4.7 | answered |
| DeepSeek R1 Distill 1.5B | 6.4 | 4.8 | all 120 tokens spent on reasoning, no answer text yet |
| Llama 3.2 3B | 18.1 | 2.4 | answered |
| Qwen2.5 Coder 3B | 17.3 | not reported | answer cut off by a collision |
| Gemma 3 4B | 17.4 | 1.9 | answered |
| Phi-4 Mini 3.8B | 13.1 | 1.8 | answered |
| Qwen2.5 Coder 7B | 43.6 | 1.07 | answered |
| DeepSeek R1 Distill 7B | 24.3 | 1.07 | all 120 tokens spent on reasoning |
| Qwen3 8B | none | none | **no output in this run** (sensor at 94.9 °C; cause not established) |

During the run there was never more than one model process.

## Replies in Hindi and Gujarati (2026-12-19, OnePlus 6T, CPU, Q4_K_M)

Physical-device reading, one run each, 60 to 70 new tokens, phone also drawing
the screen; the guard paused the larger models several times for heat, so the
times include those pauses. Each request carried the system instruction from
`apps/server/src/language.ts`.

| Input | Model | Time | Result |
|---|---|---|---|
| "shopping kaise kare" | Gemma 3 1B | 15-17 s | Correct Hindi in Devanagari |
| "shopping kaise kare" | Llama 3.2 3B | 52 s | Correct Hindi |
| "shopping kaise kare" | Qwen3 4B | 67 s | Correct Hindi |
| Gujarati in Latin letters | Gemma 3 1B | 8 s | Wrong: answered in Telugu |
| Gujarati in Latin letters | Llama 3.2 3B | 43 s | Gujarati, on topic |
| Gujarati in Latin letters | Gemma 3 4B | 36-45 s | Gujarati script, but asked the user what they wanted instead of answering |
| Gujarati in Latin letters | Qwen3 4B | 57 s | Gujarati script, misread the question |
| Gujarati in Gujarati script | Gemma 3 1B | 14 s | Gujarati, on topic |
| Gujarati in Gujarati script | Gemma 3 4B | 51-53 s | Correct Gujarati steps |

Auto mode, checked on the phone after the change: Hindi (either script) goes
to Gemma 3 1B, Gujarati (either script) to Gemma 3 4B, English stays on
Qwen3 1.7B. Not tested: any language other than Hindi and Gujarati, and the
quality of longer answers. Nobody fluent has reviewed the answers.
