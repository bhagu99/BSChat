# Roadmap

Target: OnePlus 6T McLaren (`fajita`, Snapdragon 845, Adreno 630, 10 GB RAM, 256 GB UFS). The phases follow the project brief. A phase item counts as done only with evidence on the real phone; passing CI is recorded separately.

Legend: **done** (phone evidence), **written** (code and CI tests, not yet run on the phone), **open**.

## Phase 1: Functional application

| Item | State |
|---|---|
| llama.cpp CPU inference on the phone | **done** for Qwen3 0.6B (H3 Linux, see MEASUREMENTS) |
| Local API, OpenAI-compatible, streaming, stop | **done**: answers from Qwen3 0.6B, 1.7B and 4B through the API on the phone. Stop and conversation storage are covered by CI tests only |
| Conversation history (create, rename, pin, search, delete) | **written** (`apps/server`, SQLite) |
| `llama-server` built for the phone | **done** (H3 Linux inference package) |
| Node.js on the phone | **done**: official Node.js 24.24.0 linux-arm64 runs from `/data`, including built-in SQLite |
| Server running on the phone, reached over USB networking | **done** (`scripts/phone/start.sh`, API key required) |
| Qwen3 1.7B as the default model | **done**: 4.3 generated tokens/s sustained on the CPU, served through the API |
| Chat interface (Next.js, streaming, Markdown, code blocks, formulas, dark and light) | **written** (`apps/web`), checked in a desktop browser with stand-in answers only |

## Phase 2: Hardware acceleration

| Item | State |
|---|---|
| Vulkan on the Adreno 630 | **done, experimentally**: works only with an H3-only Mesa patch and a longer kernel GPU watchdog, both on a branch |
| CPU against GPU benchmark | **done** for Qwen3 0.6B, 1.7B, 4B and Stable Diffusion 1.5. Chat: CPU wins by 5 to 7× at every size. Images: GPU wins by 2.7× |
| Backend chosen from benchmarks | **open** in code. The measured answer today is CPU for every chat model |
| Memory budget before loading | **written** (file size plus overhead against available RAM minus a reserve) |
| Model switching, one model resident | **done** on the phone |
| LRU cache of several models, context-length adjustment, recovery after out-of-memory | **open** |

## Phase 3: Multi-model intelligence

Router: **written** as fixed rules (`apps/server/src/router.ts`, model `auto`, coding / mathematics / reasoning / general); with only general models installed every request still lands on the general model, which the answer labels. A classifier model as fallback, the coding, reasoning and vision models, and the model manager with verified downloads are **open**. Each model is verified (architecture, runtime, licence, quantization, ARM64) before it leaves the `candidate` state in the registry.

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

1. Use the interface by hand with a real model (from a PC browser over USB); fix what that shows.
2. Start BSChat at boot instead of by hand.
3. Model downloads with checksum verification in the server.
