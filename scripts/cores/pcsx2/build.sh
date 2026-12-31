#!/usr/bin/env bash
# Rebuilds the PlayStation 2 core in public/cores/pcsx2 from source. It isn't a
# libretro core and has its own toolchain, so ../build.sh doesn't cover it.
#
# The source is https://github.com/TabStationToo/TabStationToo (PCSX2 compiled to
# WebAssembly, GPL-3.0) plus joetemulator.patch, which makes the module a factory
# like the other cores' and exports pause, fast-forward, reset, PCSX2's settings and
# memory reads for achievements. The patch also speeds up the games PCSX2 runs without MTVU, such as
# PaRappa the Rapper 2: it compiles their VU1 code, which was interpreted, and skips
# their waits for DMA. While only VU1's or the GIF's transfers are due, the I/O
# processor runs in larger slices. The VU1 status flag's sticky bits, a tenth of the
# time VU1 code took, are only kept once a program reads the flag (PCSX2's flag speed
# hack, on by default). Games PCSX2 runs without clamping, such as Hitman: Blood
# Money, get their VU code compiled too, only where it's worth it, and VU0 runs a
# program in one go while VIF0 waits for it. Waits for the clock are skipped. A save
# state is compressed while the game goes on. A VU register minus itself is 0, as on
# the console, where Hitman's picture stood still. A target cleared while it's being
# drawn to is cleared before the next draw, not after it, which left Dark Cloud's intro
# black. No BIOS is included: the app asks for the user's own.
#
# Usage: scripts/cores/pcsx2/build.sh
#
# Requires podman or docker and about 4 GB of disk. Sources, libraries and objects
# are kept in $WORK, so a rerun only rebuilds what changed.
set -euo pipefail

TST_REPO=https://github.com/TabStationToo/TabStationToo.git
TST_REF=f68725cc22bdac6b56483e756e1bc527b6b0d17e

HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-$HERE/.build}"
JOBS="${JOBS:-$(nproc)}"
IMAGE="localhost/joetemulator-pcsx2:$(sha256sum "$HERE/Containerfile" | cut -c1-8)"

# ── inside the container ─────────────────────────────────────────────────────
if [ "${1:-}" = "--inside" ]; then
  export HOME="$WORK/home" CCACHE_DIR="$WORK/ccache" CMAKE_BUILD_PARALLEL_LEVEL="$JOBS"
  export EM_CACHE="$WORK/emcache"
  mkdir -p "$HOME"
  SRC="$WORK/TabStationToo"

  # Always patched from the pinned commit, so an edited patch applies cleanly.
  [ -d "$SRC/.git" ] || git init -q "$SRC"
  cd "$SRC"
  git cat-file -e "$TST_REF^{commit}" 2>/dev/null || git fetch -q --depth=1 "$TST_REPO" "$TST_REF"
  git checkout -q -f --detach "$TST_REF"
  [ -s /recipe/joetemulator.patch ] && git apply /recipe/joetemulator.patch

  if [ ! -f "$WORK/deps/.done" ]; then
    (cd "$WORK" && "$SRC/tools/wasm/build-dependencies-wasm.sh" "$WORK/deps")
    touch "$WORK/deps/.done"
    rm -rf "$WORK/deps-build-wasm"
  fi

  export EM_COMPILER_WRAPPER=ccache
  emcmake cmake -B "$WORK/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DENABLE_TESTS=OFF \
    -DCMAKE_PREFIX_PATH="$WORK/deps" -DCMAKE_FIND_ROOT_PATH="$WORK/deps" \
    -DCMAKE_POLICY_VERSION_MINIMUM=3.5
  ninja -C "$WORK/build" -j "$JOBS" pcsx2-wasm 2>&1 | tee "$WORK/build.log"
  # wasm-ld turns calls with mismatched signatures into traps.
  if grep -n "signature mismatch" "$WORK/build.log"; then exit 1; fi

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

echo "==> installing into public/cores/pcsx2"
SRC="$WORK/TabStationToo"
OUT="$CORES/pcsx2"
rm -rf "$OUT"
mkdir -p "$OUT/licenses"
cp "$WORK/build/bin/"pcsx2-wasm.{js,wasm,data} "$SRC/pcsx2-wasm/web/disc-worker.js" "$OUT/"
cp "$SRC/COPYING.GPLv3" "$OUT/licenses/pcsx2.txt"
cp "$SRC/bin/docs/ThirdPartyLicenses.html" "$OUT/licenses/pcsx2-libraries.html"
cat > "$OUT/sources.json" <<JSON
{
  "tabstationtoo": { "source": "${TST_REPO%.git}", "revision": "$TST_REF", "patch": "scripts/cores/pcsx2/joetemulator.patch" }
}
JSON
ls -l "$OUT"
