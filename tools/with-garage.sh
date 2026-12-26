#!/bin/sh
set -eu
for arg in "$@"; do
  if [ "$arg" = "--stack" ]; then exec "$@"; fi
done
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if ! command -v garage >/dev/null; then
  if [ "$(uname -sm)" != "Linux x86_64" ]; then
    echo 'Install Garage 2.6.0 on PATH' >&2
    exit 1
  fi
  curl -fsSL --retry 3 https://garagehq.deuxfleurs.fr/_releases/v2.6.0/x86_64-unknown-linux-musl/garage -o "$work/garage"
  echo "c270bd65431ca32f0b0d5df23bab71e3b64a08517fdf9037968f146ed17c51c7  $work/garage" | sha256sum -c -
  chmod +x "$work/garage"
  export PATH="$work:$PATH"
fi
curl -fsSL --retry 3 https://raw.githubusercontent.com/chalmers-choir/csk-infra/6626117ebe901d590c61d48d537dfab812aaccea/scripts/garage-test.py -o "$work/garage-test.py"
TEST_GARAGE=1 python3 "$work/garage-test.py" "$@"
