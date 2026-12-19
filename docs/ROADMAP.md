# Roadmap

Target: OnePlus 6T McLaren (`fajita`, Snapdragon 845, Adreno 630, 10 GB RAM, 256 GB UFS). The phases follow the project brief. A phase item counts as done only with evidence on the real phone; passing CI is recorded separately.

Legend: **done** (phone evidence), **written** (code and CI tests, not yet run on the phone), **open**.

## Phase 1: Functional application

| Item | State |
|---|---|
| llama.cpp CPU inference on the phone | **done** for Qwen3 0.6B (H3 Linux, see MEASUREMENTS) |
| Local API, OpenAI-compatible, streaming, stop | **written** (`apps/server`) |
| Conversation history (create, rename, pin, search, delete) | **written** (`apps/server`, SQLite) |
| `llama-server` built for the phone | **open**: added to the H3 Linux inference build, waiting for CI |
| Node.js on the phone | **open**: the phone's system uses glibc, so the official arm64 build should run from `/data`; not tried |
| Server running on the phone, reached over USB networking | **open** |
| Qwen3 1.7B as the default model | **done** as a measurement: 4.3 generated tokens/s on the CPU. Not yet served through the API |
| Chat interface (Next.js, streaming, Markdown, code blocks, formulas, dark and light) | **written** (`apps/web`), checked in a desktop browser with stand-in answers only |

## Phase 2: Hardware acceleration

| Item | State |
|---|---|
| Vulkan on the Adreno 630 | **done, experimentally**: works only with an H3-only Mesa patch and a longer kernel GPU watchdog, both on a branch |
| CPU against GPU benchmark | **done** for Qwen3 0.6B and Stable Diffusion 1.5. Chat: CPU wins by about 7×. Images: GPU wins by 2.7× |
| Backend chosen from benchmarks | **open** in code. The measured answer today is CPU for every chat model |
| Memory budget before loading | **written** (file size plus overhead against available RAM minus a reserve) |
| Model switching, one model resident | **written** (the supervisor stops one model before starting the next) |
| LRU cache of several models, context-length adjustment, recovery after out-of-memory | **open** |

## Phase 3: Multi-model intelligence

Router (rules first, Qwen3 0.6B as a fallback classifier), coding, reasoning and vision models, model manager with verified downloads and checksums. **Open.** Each model is verified (architecture, runtime, licence, quantization, ARM64) before it leaves the `candidate` state in the registry.

## Phase 4: Advanced assistant

Voice (whisper.cpp, text to speech), documents and local search, persistent memory, local tools with confirmation, MCP client. **Open.** Audio input and output on this kernel are unverified.

## Phase 5: BSChat OS

Boot straight into the interface on the phone's screen. **Open.** Known constraint: the 6T's bootloader does not start a ramdisk much above 36 MB, so the browser, Node.js and the app must live on `/data`, not in the boot image. Display output, audio, Bluetooth and camera are unverified on this kernel.

## Phase 6: Experimental

Storage-backed inference for larger models, image generation in the app (already measured outside it), DSP acceleration. **Open.** No open Hexagon DSP inference runtime for mainline Linux is known to this project; it stays out of scope until one is found and verified.

## Expectations to correct early

These follow from measurements, or are estimates where marked.

- Chat speed is set by the CPU. Measured: 12 to 16 tokens/s for a 0.6B model. Measured: 4.3 tokens/s at 1.7B and 1.9 at 4B. **Estimate** by scaling: about 1 at 8B. The larger defaults in the brief will feel slow.
- The GPU does not speed up chat models on this phone. It does speed up image generation.
- Heat limits sustained work: long jobs are paused at 85 °C hundreds of times.
- Swap makes larger models fit, not faster.

## Next steps, in order

1. Get `llama-server` and Node.js onto the phone; run `apps/server` there; measure time to first token through the API.
2. Use the interface with a real model on the phone; fix what that shows.
3. Model downloads with checksum verification in the server.
