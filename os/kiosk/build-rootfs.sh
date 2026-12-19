#!/bin/sh
# Builds the on-device screen layer: an Alpine Linux userland holding a small
# Wayland compositor (sway), an on-screen keyboard (wvkbd) and a browser
# (Chromium). It runs on the phone from a folder on storage, entered with
# chroot from H3 Linux; H3 Linux's kernel, drivers and network are used as they
# are. Run inside an arm64 Alpine container (see .github/workflows/kiosk-rootfs.yml).
set -eu
SRC="${1:-/src}"

apk add --no-cache \
  sway seatd eudev libinput \
  mesa-dri-gallium mesa-egl mesa-gles mesa-gbm \
  wvkbd grim wtype \
  chromium \
  font-dejavu font-noto font-noto-all font-noto-cjk font-noto-emoji \
  xkeyboard-config dbus

# Phone-style keyboard layout: wvkbd built from source with our layout patch
# (see wvkbd/README.md). The packaged wvkbd stays installed as a fallback.
WVKBD_VER=0.21
WVKBD_SHA256=9fbe3beca107d1ebbee90116d891a353df8deadeea491edea96fb29a5bff9378
apk add --no-cache --virtual .wvkbd-build build-base pkgconf wayland-dev libxkbcommon-dev pango-dev patch
mkdir /tmp/wvkbd && cd /tmp/wvkbd
wget -q -O wvkbd.tar.gz "https://git.sr.ht/~proycon/wvkbd/archive/v$WVKBD_VER.tar.gz"
echo "$WVKBD_SHA256  wvkbd.tar.gz" | sha256sum -c
tar -xzf wvkbd.tar.gz && cd "wvkbd-v$WVKBD_VER"
for f in config layout keymap; do cp "$f.mobintl.h" "$f.bschat.h"; done
patch -p1 < "$SRC/wvkbd/bschat-layout.patch"
# A key that forces Shift (such as "?") must still type its own character when
# Shift is already on; upstream toggles the modifier instead.
grep -q 'kb->mods ^ k->code_mod' keyboard.c
sed -i 's/kb->mods ^ k->code_mod/kb->mods | k->code_mod/' keyboard.c
make LAYOUT=bschat wvkbd-bschat
install -m 755 wvkbd-bschat /usr/bin/wvkbd-bschat
install -d /usr/share/licenses/wvkbd-bschat
install -m 644 LICENSE COPYING "$SRC/wvkbd/bschat-layout.patch" /usr/share/licenses/wvkbd-bschat/
cd / && rm -rf /tmp/wvkbd
apk del .wvkbd-build

# The browser runs as an unprivileged user; seatd hands it the display and the
# touch panel.
addgroup -S seat 2>/dev/null || true
adduser -D -u 1000 -s /bin/sh kiosk
for g in seat video input; do addgroup kiosk "$g"; done

install -d /etc/bschat-kiosk
install -m 644 "$SRC/files/sway.conf" /etc/bschat-kiosk/sway.conf
install -m 755 "$SRC/files/bschat-session" /usr/local/bin/bschat-session
install -m 755 "$SRC/files/bschat-browser" /usr/local/bin/bschat-browser

# What is inside, for licence review and for reproducing a build.
apk info -v | sort > /etc/bschat-kiosk/packages.txt
cat /etc/alpine-release > /etc/bschat-kiosk/alpine-release
