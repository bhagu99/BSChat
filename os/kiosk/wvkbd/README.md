# Phone keyboard layout

`bschat-layout.patch` turns a copy of wvkbd's `mobintl` layout into the
`bschat` layout: a letters page without the Esc, arrow and number rows, a
"?123" symbols page, an emoji key, larger rounded keys. Its keymap is US
English (wvkbd's own "latin" keymap puts ? on Shift+period).

`check-layout.py DIR` checks, for the patched files in DIR, that every key on
the two pages types the character drawn on it.

wvkbd is licensed GPL-3.0-or-later, and so is this patch (it modifies wvkbd's
own files). The rest of BSChat is MIT; the two are separate programs.

Source: https://git.sr.ht/~proycon/wvkbd, tag v0.21, the same version Alpine
3.25 packages. `../build-rootfs.sh` downloads that archive, checks its
SHA-256, applies the patch and builds `wvkbd-bschat`.
