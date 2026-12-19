# Architecture decisions

Each entry: what was decided, why, and what would change it.

## 1. The OS layer is H3 Linux, not a copy of it

BSChat needs a kernel, boot image, storage, swap, thermal guard and GPU driver for the 6T. H3 Linux already provides these and was accepted on the real phone. This repository holds the application; the `os/` tree named in the brief is not duplicated here. **Changes if:** BSChat needs OS changes that do not belong in H3 Linux.

## 2. The server has no npm dependencies and no build step

`apps/server` runs as TypeScript directly on Node.js 24 (built-in type stripping), with the built-in HTTP server, SQLite (`node:sqlite`) and test runner. Reasons: the phone's boot image is size-limited, everything else is copied to `/data` by hand for now, and fewer packages means less to audit for an offline device. **Changes if:** a needed feature has no reasonable built-in.

## 3. Inference goes through `llama-server`, supervised as a child process

llama.cpp's own server already gives an OpenAI-compatible, streaming endpoint. BSChat starts one instance for the active model, waits for it to be healthy, proxies to it, and stops it before loading another model. Reasons: no native bindings to maintain, a crash in inference cannot take the API down, and unloading a model is exact (the process ends). **Cost:** switching models reloads from storage.

## 4. One model resident by default

The phone has 10 GB of RAM and models of 0.4 to 5 GB. Loading is refused when the model's size plus an overhead would leave less than a reserve free. Keeping several models resident (LRU) comes later and only where measurements show it fits.

## 5. Chat models run on the CPU on this phone

Measured: Qwen3 0.6B generates 12 to 16 tokens/s on the CPU and 1.9 on the Adreno 630. The GPU setting stays available but defaults to 0 layers. **Changes if:** a later driver or llama.cpp version measures faster on the GPU.

## 6. Localhost by default

The server listens on `127.0.0.1`. Any other address is refused at start-up unless an API key is set. Keys are compared in constant time.

## 7. The registry states how sure we are

A model is `candidate` (named only), `pinned` (exact revision, checksum, size and licence recorded) or `measured` (run on the phone). Only pinned and measured models can be installed. Download URLs must point at a fixed revision, never a branch.

## 8. The interface is a static export served by the API server

`apps/web` is a Next.js app built with `output: "export"`; `apps/server` serves the resulting files. The brief names Next.js API routes for the back end, but a second Node.js process on a 10 GB phone that also holds a multi-gigabyte model buys nothing here: the API already exists in `apps/server`. **Changes if:** a feature needs server rendering.
