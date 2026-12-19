# BSChat

An offline, multi-model AI assistant for the OnePlus 6T (McLaren Edition, `fajita`). No cloud API, no subscription, no network needed after setup.

**Status: early.** What exists today is the local API server, the model registry and a first chat interface. The server runs on the phone and answers from real models over USB networking; the interface is served from the phone but has only been exercised by hand with stand-in answers. Nothing appears on the phone's own screen yet. See [docs/ROADMAP.md](docs/ROADMAP.md) for what is done and what is not, and [docs/MEASUREMENTS.md](docs/MEASUREMENTS.md) for every number measured on the real phone.

## What works

| Part | State |
|---|---|
| `apps/server`: OpenAI-compatible chat endpoint, streaming, stop, conversation history in SQLite, model list, system readings, API key, memory budget before loading a model, serves the interface | 16 tests pass in CI against a stand-in for `llama-server`; runs on the phone with Qwen3 0.6B, 1.7B and 4B |
| `apps/web`: chat interface (history, search, pin, rename, temporary chat, streaming, stop, regenerate, edit, Markdown, code, formulas, dark and light) | Written, checked in a desktop browser against stand-in answers. Not yet used with a real model or on the phone |
| `models/registry.json`: every model from the project brief, with its verification state | 4 models pinned by revision and checksum; the rest are candidates that cannot be enabled |
| Operating system for the phone | Provided by [H3 Linux](https://github.com/bhagu99/h3-linux), which boots on the 6T from RAM without flashing anything |
| Model router, voice, documents, tools, attachments | Not started |

## Run the server (development PC or phone)

Needs Node.js 24 or newer and a `llama-server` binary from llama.cpp. There are no npm dependencies.

```sh
cd apps/server
npm test                       # no model needed
BSCHAT_MODELS_DIR=/path/to/models BSCHAT_LLAMA_SERVER=/path/to/llama-server npm start
```

Put a model file from the registry into the models directory under the registry's `file` name. Then:

```sh
curl http://127.0.0.1:8787/v1/models
curl http://127.0.0.1:8787/v1/chat/completions -H 'content-type: application/json' \
  -d '{"model":"qwen3-0.6b","stream":true,"messages":[{"role":"user","content":"Hello"}]}'
```

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `BSCHAT_HOST` | `127.0.0.1` | Address to listen on. Anything else requires `BSCHAT_API_KEY` |
| `BSCHAT_PORT` | `8787` | Port of the BSChat API |
| `BSCHAT_API_KEY` | unset | When set, every route except `/healthz` needs `Authorization: Bearer <key>` |
| `BSCHAT_DATA_DIR` | `./data` | Database and models |
| `BSCHAT_MODELS_DIR` | `<data>/models` | Where model files are |
| `BSCHAT_LLAMA_SERVER` | `llama-server` | The llama.cpp server binary |
| `BSCHAT_LLAMA_PORT` | `8788` | Local port for the supervised `llama-server` |
| `BSCHAT_THREADS` | `4` | CPU threads for inference |
| `BSCHAT_CONTEXT` | `4096` | Context length in tokens |
| `BSCHAT_GPU_LAYERS` | `0` | Layers on the GPU. Keep 0 on the 6T: the GPU is slower for chat models (see measurements) |
| `BSCHAT_RESERVE_MB` | `1024` | RAM that must stay free after loading a model |
| `BSCHAT_WEB_DIR` | `apps/web/out` if built | Folder of the built interface to serve |
| `BSCHAT_CORS_ORIGIN` | unset | One extra browser origin allowed to call the API (development) |
| `BSCHAT_DEFAULT_MODEL` | first installed general model | Model for general requests when the client asks for `auto` |
| `BSCHAT_OVERHEAD_MB` | `512` | Added to a model's file size when its real peak memory is not yet measured |

### API

| Route | Purpose |
|---|---|
| `GET /v1/models` | Installed chat models |
| `POST /v1/chat/completions` | OpenAI-style chat, with `stream`. Model `auto` picks by fixed rules and reports the choice in the `x-bschat-model` and `x-bschat-route` headers. Add `conversation_id` and send only the new user message to continue a stored conversation |
| `GET /api/models` | The whole registry with installed and active flags |
| `GET /api/system` | Memory, swap, hottest temperature, battery, active model |
| `GET, POST /api/conversations`, `GET, PATCH, DELETE /api/conversations/:id` | History: list, search (`?q=`), create, rename, pin, delete |
| `POST /api/conversations/:id/truncate` | Drop a message and all later ones (regenerate, edit) |

## Phone, installation and recovery

On the phone BSChat lives in `/data/bschat` and is started with `scripts/phone/start.sh`; the comment at the top of that script lists what goes where. A computer on the USB cable then opens `http://172.16.42.1:8787` and enters the key from `/data/bschat/api-key`.


BSChat does not ship its own OS image yet. The phone side is H3 Linux: it is started with `fastboot boot` from RAM, keeps Android's other slot and the partition backup untouched, and never writes the bootloader, modem or calibration partitions. Its repository documents the boot, storage and recovery procedure. Android's `userdata` on the development phone was erased, with the owner's approval, to hold models and data.

## Licence

MIT for this repository. Models have their own licences, recorded per model in the registry; a model is only enabled once its licence has been checked.
