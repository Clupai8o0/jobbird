#!/bin/sh
set -eu
# Render mounts a fresh disk owned by root. The server and Chromium run without root privileges.
if [ "$(id -u)" = "0" ]; then
    chown -R jobbird:jobbird /var/data
    exec gosu jobbird "$@"
fi
exec "$@"
