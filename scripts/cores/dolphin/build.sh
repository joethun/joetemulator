#!/usr/bin/env bash
# Rebuilds the Dolphin (GameCube and Wii) core in public/cores from source: the
# threaded archive and the WebGPU renderer it starts (dolphin-webgpu/). It has
# its own recipe and toolchain, so ../build.sh doesn't cover it.
#
# The source is https://github.com/MoonlarkStudios/dolphin-web, which pins
# everything else (Dolphin, wasm-dolphin, RetroArch, Emscripten, Rust), plus
# joetemulator.patch: Wii discs, WiiWare and remotes, the fonts the consoles have
# built in, discs streamed from storage, fast-forward, disc swaps, settings,
# memory and disc reads for achievements, memory cards that stay in when a save
# state loads, and speed: Wii games, code linked while a game
# runs and whatever else it turns out to be running get the region compiler too,
# more kinds of memory access are inlined, float instructions take shorter paths,
# and all of it makes less code, which is what a busy scene is limited by. It also
# keeps the renderer from throwing away passes with a texture copy or a large model
# in them. The build stops if the Dolphin core underneath isn't the one that pin
# records. test/region-memory-oracle.mjs and test/region-float-oracle.mjs in there
# check the inlined instructions against Dolphin's interpreter.
#
# Usage: scripts/cores/dolphin/build.sh
#
# Requires podman or docker, x86-64 Linux and about 6 GB of disk. Sources and
# toolchain are kept in $WORK, so a rerun only rebuilds what changed.
set -euo pipefail

DOLPHIN_WEB_REPO=https://github.com/MoonlarkStudios/dolphin-web.git
DOLPHIN_WEB_REF=f4edf1b46b501e21b1c434f20a695facf2d6820b
LIBRETRO_H=https://raw.githubusercontent.com/libretro/libretro-common/ae22debd425c33fe355ac2e51d9a140d7e8b3fa6/include/libretro.h

HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-$HERE/.build}"
JOBS="${JOBS:-$(nproc)}"
IMAGE="localhost/joetemulator-dolphin:$(sha256sum "$HERE/Containerfile" | cut -c1-8)"

# ── inside the container ─────────────────────────────────────────────────────
if [ "${1:-}" = "--inside" ]; then
  export HOME="$WORK/home" PATH="$WORK/home/.cargo/bin:$PATH" CI=1 JOBS EMCC_CORES="$JOBS"
  export DOLPHIN_SOURCE="$WORK/dolphin-web/vendor/wasm-dolphin"
  mkdir -p "$HOME"

  fetch() { # dir repo commit
    [ -d "$1/.git" ] || git init -q "$1"
    [ "$(git -C "$1" rev-parse -q --verify HEAD || true)" = "$3" ] && return
    git -C "$1" fetch -q --depth=1 "$2" "$3"
    git -C "$1" checkout -q --detach "$3"
  }
  # Always patched from the pinned commit, so an edited patch applies cleanly.
  # Committed because only committed sources get packaged.
  [ -d "$WORK/dolphin-web/.git" ] || git init -q "$WORK/dolphin-web"
  cd "$WORK/dolphin-web"
  git cat-file -e "$DOLPHIN_WEB_REF^{commit}" 2>/dev/null || git fetch -q --depth=1 "$DOLPHIN_WEB_REPO" "$DOLPHIN_WEB_REF"
  git checkout -q -f --detach "$DOLPHIN_WEB_REF"
  git apply --index /recipe/joetemulator.patch
  git -c user.name=joetemulator -c user.email=joetemulator@localhost commit -qm "Changes for Joe T Emulator"
  pin() { node -p "require('./scripts/runtime.json').$1"; }
  fetch "$DOLPHIN_SOURCE" "$(pin upstream)" "$(pin revision)"
  mkdir -p vendor/libretro-common/include
  curl -fsSL "$LIBRETRO_H" -o vendor/libretro-common/include/libretro.h

  command -v rustup >/dev/null || rustup-init -y --profile minimal --default-toolchain none --no-modify-path
  (cd compiler && rustup toolchain install 1.93.0 --profile minimal \
    --component clippy --component rustfmt --target wasm32-unknown-unknown --no-self-update)
  npm ci --ignore-scripts --no-audit --no-fund
  npm run fetch:emulatorjs

  (cd "$DOLPHIN_SOURCE" && npm run build:core:repro -- --jobs "$JOBS")
  for ext in js wasm; do
    f="dolphin-core-upstream.$ext"
    cmp "$DOLPHIN_SOURCE/build/repro/linux-x64/core/$f" "$DOLPHIN_SOURCE/cores/dolphin/$f"
  done
  npm run check:upstream
  npm run build:emulatorjs
  npm run test:emulatorjs-build
  rm -rf "$WORK/bundle"
  npm run bundle:emulatorjs -- "$WORK/bundle"
  exit 0
fi

# ── host ─────────────────────────────────────────────────────────────────────
CORES="$(cd "$HERE/../../../public/cores" && pwd)"
ENGINE="$(command -v podman || command -v docker || true)"
[ -n "$ENGINE" ] || { echo "podman or docker is required" >&2; exit 1; }
"$ENGINE" image inspect "$IMAGE" >/dev/null 2>&1 || "$ENGINE" build -t "$IMAGE" -f "$HERE/Containerfile" "$HERE"

mkdir -p "$WORK"
WORK="$(cd "$WORK" && pwd)"
case "$ENGINE" in *podman) user=(--userns=keep-id) ;; *) user=(--user "$(id -u):$(id -g)") ;; esac
# Mounted at its own path: the build trees record absolute paths.
"$ENGINE" run --rm --init "${user[@]}" -v "$WORK:$WORK:z" -v "$HERE:/recipe:ro,z" \
  -e WORK="$WORK" -e JOBS="$JOBS" -e GIT_TERMINAL_PROMPT=0 -w "$WORK" \
  "$IMAGE" bash /recipe/build.sh --inside

echo "==> installing into public/cores"
cp "$WORK/bundle/data/cores/dolphin-thread-wasm.data" "$CORES/"
rm -rf "$CORES/dolphin-webgpu"
cp -r "$WORK/bundle/data/cores/dolphin-webgpu" "$CORES/"
cp -r "$WORK/bundle/licenses" "$WORK/bundle/sources.json" "$CORES/dolphin-webgpu/"
