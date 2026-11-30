#!/bin/sh
# Linux CI runs browser replays with their local app, API and issuer on loopback.
set -eu
exec sudo -n unshare --net -- sh -ec '
  ip link set lo up
  runner=$1
  runner_path=$2
  shift 2
  exec sudo -n -H -u "$runner" -- env PATH="$runner_path" "$@"
' sh "$(id -un)" "$PATH" "$@"
