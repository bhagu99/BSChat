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
  font-dejavu font-noto font-noto-emoji \
  xkeyboard-config dbus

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
