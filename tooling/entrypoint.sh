#!/bin/sh
set -e
[ "$DEVOS_MAINTENANCE" = "1" ] && exec sleep infinity
exec node src/server/main.ts
