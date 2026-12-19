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

Qwen3 8B, the coding and reasoning models, peak memory per model, time to first token through the BSChat server, battery drain per answer, everything about voice, vision and documents.
