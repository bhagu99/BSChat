# BSChat interface

Next.js app exported as static files (`npm run build` writes `out/`). `apps/server` serves that folder, so the phone runs a single Node.js process.

```sh
npm install
npm run build                 # then start apps/server; it finds ../web/out
node ../server/dev/demo.ts    # interface work without a model: stand-in answers
```

For `npm run dev`, set `NEXT_PUBLIC_API_BASE=http://127.0.0.1:8787` and start the server with `BSCHAT_CORS_ORIGIN=http://localhost:3000`.

In this pass: new chat, temporary chat, history with search, rename, pin and delete, model selector, streaming, stop, regenerate, edit a sent message, copy answer, copy code, Markdown tables, formulas, code colouring, dark and light mode, phone layout with a slide-in menu. Not yet: attachments, camera, voice, offline service worker.
