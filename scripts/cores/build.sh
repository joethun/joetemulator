#!/usr/bin/env bash
# Rebuilds the EmulatorJS cores in public/cores from source, linking each one
# against the EmulatorJS RetroArch fork plus retroarch-memory-map.patch (adds
# the ejs_get_memory_map export read by src/lib/cheevos). The recipe is
# EmulatorJS/build's (build.sh + cores.json); Emscripten is 4.0.23, which is
# what that CI actually used for the stock cores (it is the only release with
# both `_poll_js` and the named preload-plugin functions; build_env.sh's
# 3.1.74 is not it).
#
# dolphin is not built here either: see dolphin/build.sh.
# melondsds is not built here: it has its own recipe and toolchain, see
# https://github.com/joethun/melondsds.
#
# A core with a <name>/joetemulator.patch gets it applied first. azahar's runs
# vertex shaders on the graphics card, keeps translated code between the
# console's cores, fixes a deadlock on file reads, has the page show the
# console's keyboard, has the touch cursor reach the screen's edges, and does without what WebGL lacks: it converts depth
# buffers to textures another way, keeps the fog and lighting tables in
# ordinary textures, and leaves out shadow maps.
#
# flycast is upstream Flycast plus flycast-wasm, which adds a recompiler that
# makes WebAssembly out of the console's code. Its patch here is for what that
# leaves out: it makes the recompiler work with threads' shared memory, throws
# C++ exceptions the way browsers do them, names memory cards after the game's
# file, for the page to find, keeps the console's memory in place when it's
# reset, and tells the page how much time has passed in the game.
#
# mednafen_psx_hw's turns pixels into a format GLES has as they're loaded, rather
# than as they're used, which left the colors of videos wrong.
#
# ppsspp's puts back its CHD reader, which web builds do without, and crashed for
# lack of.
#
# puae's lets it wait for the threads that read a CD, which crashed it.
#
# Usage:
#   scripts/cores/build.sh                 # all cores listed below
#   scripts/cores/build.sh fceumm gambatte # just these
#
# Cores are only built with threads and WebGL 2, the one build the app loads.
# Each reuses core.json, license.txt and build.json from the archive already in
# public/cores. A core that fails is reported at the end and the rest still get
# built and installed.
#
# Requires podman or docker; the build image (Containerfile) is created on
# first use. Replaced archives are backed up to
# scripts/cores/.build/backup/ before new ones are copied into public/cores.
set -euo pipefail

# Tips of each repo's default branch on 2026-11-02.
RETROARCH_REPO=https://github.com/EmulatorJS/RetroArch.git
RETROARCH_REF=97f2cfa65d01d57406e4ce9459242c8ada7c7e3b   # v1.22.2 branch

FLYCAST_WASM_REPO=https://github.com/nasomers/flycast-wasm.git
FLYCAST_WASM_REF=16e9c7b4b7065a4bd42e7490e8aab3e9283d5415

# name | repo | commit | buildpath | makefile | extra make args | builder
# builder is make unless noted: ppsspp runs the core's own emscripten script,
# cmake uses CMAKE_ARGS_<name> below.
CORES_TABLE='
a5200|https://github.com/EmulatorJS/a5200|ad6fa8cebc2698b23d0c60d4c975b4ea3a37e76a|./|Makefile||make
azahar|https://github.com/EmulatorJS/azahar|62cfcfb5e488f158f5f7ba83b725bb0ddd04da44|./|||cmake
beetle_vb|https://github.com/EmulatorJS/beetle-vb-libretro|f94d3e8f285a5ba1d011b224655f113c96a55235|./|Makefile||make
desmume|https://github.com/EmulatorJS/desmume|c6317a446c3146ee30efe55a5c0763975a100ce7|./desmume/src/frontend/libretro|Makefile.libretro||make
desmume2015|https://github.com/EmulatorJS/desmume2015|b4ae0af744cf8f7895f3586ece449f876f3142e6|./desmume|Makefile.libretro||make
dosbox_pure|https://github.com/EmulatorJS/dosbox-pure|ef363f86d7ce7ff632064d969b891be2932dd767|./|Makefile||make
fbalpha2012_cps1|https://github.com/EmulatorJS/fbalpha2012_cps1|d6f5267a3abe8b079ed31d2ab3521911e6498372|./|makefile.libretro||make
fbalpha2012_cps2|https://github.com/EmulatorJS/fbalpha2012_cps2|3fb5b89d2ab719e45e814e1ad0b5ff721bffdff2|./|makefile.libretro||make
fbneo|https://github.com/EmulatorJS/FBNeo|d5f072e147cfd01cb7c095470fd9c5c2697753d8|./src/burner/libretro|Makefile||make
fceumm|https://github.com/EmulatorJS/libretro-fceumm|e1630de02074801eb96f3bc4ff33f69df9554c69|./|Makefile.libretro||make
flycast|https://github.com/flyinghead/flycast|2c48c0188a2afc158b02b6d1865d898756a03071|./|||cmake
freeintv|https://github.com/EmulatorJS/FreeIntv|d80fbad3922dc3d082410b5b379073614bec1842|./|Makefile||make
gambatte|https://github.com/EmulatorJS/gambatte-libretro|c8c8bb71e0abeec34c753eab0e754e4cab61445a|./|Makefile.libretro||make
gearcoleco|https://github.com/EmulatorJS/Gearcoleco|5ee7ca213a491007ed82e411823fd0ccbe7614cd|./platforms/libretro/|Makefile||make
genesis_plus_gx|https://github.com/EmulatorJS/Genesis-Plus-GX|63f0c6870601c4bde3836519cb80d79b5798677f|./|Makefile.libretro||make
handy|https://github.com/EmulatorJS/libretro-handy|3559612a695cf54e0ba39f39327b643b0670b322|./|Makefile||make
mame2003|https://github.com/EmulatorJS/mame2003-libretro|d4d26b007b1be7887dc686d8e1198cad1094452d|./|Makefile||make
mame2003_plus|https://github.com/EmulatorJS/mame2003-plus-libretro|10d708576a7b42e347bf61aecdb6e87783be5d1d|./|Makefile||make
mednafen_ngp|https://github.com/EmulatorJS/beetle-ngp-libretro|10f91c135bb27ce23407fbb1fa2f072794da2fd7|./|Makefile||make
mednafen_pce|https://github.com/EmulatorJS/beetle-pce-libretro|a178f2f002b3ec58945061424cb412dcf18b87ce|./|Makefile||make
mednafen_pcfx|https://github.com/EmulatorJS/beetle-pcfx-libretro|b5170235dd6c93a3ad3827f142036f2c27e354bd|./|Makefile||make
mednafen_psx_hw|https://github.com/EmulatorJS/beetle-psx-libretro|779b8942761ae6a1d5857e480325ddaf80ed06d7|./|Makefile||make
mednafen_wswan|https://github.com/EmulatorJS/beetle-wswan-libretro|fbc945dc10f2ff730c739509fe414dfb2eb5c6ce|./|Makefile||make
melonds|https://github.com/EmulatorJS/melonDS|18a057d372783b42d7e297b8731f3c3d673cdcab|./|Makefile||make
mgba|https://github.com/EmulatorJS/mgba|db6592a591523ef9c45d129ed1ec792c71566d18|./|Makefile.libretro||make
mupen64plus_next|https://github.com/EmulatorJS/mupen64plus-libretro-nx|4a3925d2861f17719586dffb178c1dd5339d3a68|./|Makefile||make
nestopia|https://github.com/EmulatorJS/nestopia|c6911d40e3bfe15c7de6eded4dfcff8f9055fc17|./libretro|Makefile||make
opera|https://github.com/EmulatorJS/opera-libretro|e96e6292659b266bb6dbca69835aad069e83906e|./|Makefile||make
parallel_n64|https://github.com/EmulatorJS/parallel-n64|917b47be676d1b34e2a8dd6409188a52e2fb7265|./|Makefile||make
pcsx_rearmed|https://github.com/EmulatorJS/pcsx_rearmed|588e1338f85a5867e46245f861e3d5958e7a4592|./|Makefile.libretro||make
picodrive|https://github.com/EmulatorJS/picodrive|c38cb8a0d9099d9c5a120af17d20f5e762209bfd|./|Makefile.libretro||make
ppsspp|https://github.com/EmulatorJS/ppsspp|fa917ebd212e083912d742c830eecb242b6a98ae|./|||ppsspp
prosystem|https://github.com/EmulatorJS/prosystem-libretro|f73c953c02e104b384ae842344e4a3f25e5e5067|./|Makefile||make
puae|https://github.com/EmulatorJS/libretro-uae|063af5822129135c51b42c50522b71c8a01797dc|./|Makefile||make
smsplus|https://github.com/EmulatorJS/smsplus-gx|c642bbd0680b5959180a420036108893d0aec961|./|Makefile.libretro||make
snes9x|https://github.com/EmulatorJS/snes9x|2d4cce69f4fe1c53a2c1423cdc06f2dea8b870a1|./libretro|Makefile||make
stella2014|https://github.com/EmulatorJS/stella2014-libretro|1f578c36382bb5a86a0fe245973fa557f369738b|./|Makefile||make
vice_x128|https://github.com/EmulatorJS/vice-libretro|1b4309f4d56ded7bfc5ad7ba8d5a9a44ac3388a8|./|Makefile|EMUTYPE=x128|make
vice_x64|https://github.com/EmulatorJS/vice-libretro|1b4309f4d56ded7bfc5ad7ba8d5a9a44ac3388a8|./|Makefile|EMUTYPE=x64|make
vice_xpet|https://github.com/EmulatorJS/vice-libretro|1b4309f4d56ded7bfc5ad7ba8d5a9a44ac3388a8|./|Makefile|EMUTYPE=xpet|make
vice_xplus4|https://github.com/EmulatorJS/vice-libretro|1b4309f4d56ded7bfc5ad7ba8d5a9a44ac3388a8|./|Makefile|EMUTYPE=xplus4|make
vice_xvic|https://github.com/EmulatorJS/vice-libretro|1b4309f4d56ded7bfc5ad7ba8d5a9a44ac3388a8|./|Makefile|EMUTYPE=xvic|make
virtualjaguar|https://github.com/EmulatorJS/virtualjaguar-libretro|2279c72953b1ebdc6b2473be0abf48fe09a0f2a4|./|Makefile||make
yabause|https://github.com/EmulatorJS/yabause|7b612a6b63dc61f8a8d197e548c95846abace03c|./yabause/src/libretro|Makefile||make
'

# As in EmulatorJS/build's cores.json.
CMAKE_ARGS_azahar=(-DCMAKE_BUILD_TYPE=Release
  "-DCMAKE_CXX_FLAGS=-pthread -msimd128" "-DCMAKE_C_FLAGS=-pthread -msimd128"
  -DENABLE_LIBRETRO=ON -DENABLE_QT=OFF -DENABLE_SDL2=OFF -DENABLE_TESTS=OFF
  -DENABLE_CUBEB=OFF -DENABLE_OPENAL=OFF -DENABLE_VULKAN=OFF -DENABLE_LIBUSB=OFF
  -DENABLE_SCRIPTING=OFF -DENABLE_WEB_SERVICE=OFF -DENABLE_SOFTWARE_RENDERER=OFF
  -DENABLE_GENERIC=ON)
FLYCAST_FLAGS="-pthread -msimd128 -DJIT_PROD_BUILD=1 -DFLY_RELEASE_BUILD=1"
CMAKE_ARGS_flycast=(-DCMAKE_BUILD_TYPE=Release
  "-DCMAKE_CXX_FLAGS=$FLYCAST_FLAGS -fwasm-exceptions" "-DCMAKE_C_FLAGS=$FLYCAST_FLAGS"
  -DLIBRETRO=ON -DUSE_GLES=ON)
CMAKE_EXCLUDES="libCatch2.a libCatch2Main.a libCatch2WithMain.a libgtest.a libgtest_main.a libgmock.a libgmock_main.a"

EMSDK_VERSION="${EMSDK_VERSION:-4.0.23}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
WORK="${WORK:-$HERE/.build}"
# Tagged by Containerfile contents so a changed recipe gets a fresh image.
IMAGE="${IMAGE:-localhost/joetemulator-cores:$EMSDK_VERSION-$(sha256sum "$HERE/Containerfile" | cut -c1-8)}"

# ── inside the container ─────────────────────────────────────────────────────
if [ "${1:-}" = "--inside" ]; then
  shift
  JOBS="$(nproc)"
  RA=/work/RetroArch
  STAGE=/work/stage
  OUT=/work/out
  LOGS=/work/logs
  mkdir -p "$STAGE" "$OUT" "$LOGS" /work/src

  echo "==> RetroArch @ ${RETROARCH_REF:0:10} + memory-map patch"
  [ -d "$RA/.git" ] || git clone --quiet --filter=blob:none "$RETROARCH_REPO" "$RA"
  git -C "$RA" fetch --quiet origin
  git -C "$RA" checkout --quiet -f "$RETROARCH_REF"
  git -C "$RA" clean -fdxq
  git -C "$RA" apply /patches/retroarch-memory-map.patch
  # RetroArch's CHD reader takes the place of a core's own when both are linked,
  # and refuses discs that may have FLAC in them, which is most of them. The patch
  # leaves it out, but for opera, which has none to fall back on: that gets FLAC.
  # ppsspp's also needs its own version of LZMA.
  # A CD takes puae three threads, and it can start one again before the page has
  # taken back the last. Out of them, it'd hang, so the patch gives it more.
  git -C "$RA" apply /patches/retroarch-cores.patch
  # Azahar is linked without Asyncify, which would make every call slower. So it
  # can't wait for the page: with its patch the keyboard, which did, no longer has to.
  sed -i '/^needsAsync=/s/ "azahar"//' "$RA/emulatorjs/build-emulatorjs.sh"
  if grep -q '^needsAsync=.*azahar' "$RA/emulatorjs/build-emulatorjs.sh"; then
    echo "!! couldn't turn off Asyncify for azahar" >&2; exit 1
  fi

  # Flycast comes with disc and archive readers of its own. Its recompiler adds
  # functions to the core as it runs, and the console's errors are C++ exceptions.
  sed -i -E '/^(largeHeap|noCHD|no7Zip)=/s/\)$/ "flycast")/' "$RA/emulatorjs/build-emulatorjs.sh"
  sed -i 's/^ifeq (\$(ASYNC), 1)$/ifneq (,$(findstring flycast,$(TARGET)))\n   CFLAGS += -s SUPPORT_LONGJMP=wasm\n   LDFLAGS += -fwasm-exceptions -s ALLOW_TABLE_GROWTH=1\nendif\n\n&/' "$RA/Makefile.emulatorjs"
  if [ "$(grep -cE '^(largeHeap|noCHD|no7Zip)=.*"flycast"' "$RA/emulatorjs/build-emulatorjs.sh")" != 3 ] ||
     [ "$(grep -c 'findstring flycast' "$RA/Makefile.emulatorjs")" != 1 ]; then
    echo "!! couldn't set up RetroArch for flycast" >&2; exit 1
  fi

  # Puts flycast-wasm into a checkout of Flycast.
  add_flycast_wasm() {
    local wasm=/work/src/flycast-wasm
    { [ -d "$wasm/.git" ] || git clone --quiet "$FLYCAST_WASM_REPO" "$wasm"; } &&
    git -C "$wasm" checkout --quiet -f "$FLYCAST_WASM_REF" &&
    # The patch has this file with other line endings than Flycast does.
    sed -i 's/\r$//' "$src/shell/libretro/audiostream.cpp" &&
    git -C "$src" apply --exclude=core/deps/SDL --exclude=core/deps/DreamPicoPort-API "$wasm/patches/wasm-jit-phase1-modified.patch" &&
    mkdir -p "$src/core/rec-wasm" &&
    cp "$wasm"/patches/{rec_wasm.cpp,wasm_emit.h,wasm_module_builder.h,fly_instrument.h} "$src/core/rec-wasm/"
  }

  # Builds one core's bitcode into $STAGE/$name/.
  build_core() {
    case $builder in
      make)
        # Same make invocation as EmulatorJS/build's build.sh.
        args="INITIAL_HEAP=268435456 AUTO_MEMORY_GROWTH=1 $extra"
        echo "    bitcode"
        (
          cd "$src/$buildpath"
          rm -f ./*.bc
          emmake make -f "$makefile" clean $args >/dev/null 2>&1 || true
          # shellcheck disable=SC2086
          emmake make -j"$JOBS" -f "$makefile" platform=emscripten EMULATORJS_THREADS=1 $args
          mv ./*.bc "$STAGE/$name/"
        ) >"$LOGS/$name-core.log" 2>&1 || { echo "!! core build failed: $LOGS/$name-core.log" >&2; return 1; }
        ;;
      ppsspp)
        # The core's script builds ffmpeg too; RetroArch links ffmpeg/*.a for ppsspp.
        echo "    bitcode"
        (
          cd "$src"
          rm -rf libretro/emscripten/build "$RA/ffmpeg"
          bash libretro/emscripten/build_emscripten.sh
          cp -r libretro/emscripten/build "$RA/ffmpeg"
          mv libretro/emscripten/build/*.bc "$STAGE/$name/"
          rm -f "$OUT/ppsspp-assets.zip"
          (cd assets && zip -qr "$OUT/ppsspp-assets.zip" ./*)
        ) >"$LOGS/$name-core.log" 2>&1 || { echo "!! core build failed: $LOGS/$name-core.log" >&2; return 1; }
        ;;
      cmake)
        echo "    bitcode"
        local -n cmake_args="CMAKE_ARGS_$name"
        (
          cd "$src"
          rm -rf build-emscripten && mkdir build-emscripten && cd build-emscripten
          emcmake cmake .. "${cmake_args[@]}"
          # set -e is off in here, as the caller checks the result.
          emmake make -j"$JOBS" || exit 1
          {
            echo "create ${name}_libretro_emscripten.a"
            find . -name '*.a' -not -path './CMakeFiles/*' | sort | while read -r a; do
              case " $CMAKE_EXCLUDES " in *" ${a##*/} "*) continue ;; esac
              echo "addlib ${a#./}"
            done
            echo "save"
            echo "end"
          } > merge.mri
          emar -M < merge.mri
          mv "${name}_libretro_emscripten.a" "$STAGE/$name/${name}_libretro_emscripten.bc"
        ) >"$LOGS/$name-core.log" 2>&1 || { echo "!! core build failed: $LOGS/$name-core.log" >&2; return 1; }
        ;;
    esac
  }

  # Links the staged bitcode with RetroArch (a clean build, as upstream), then
  # packs in the metadata from the stock archive (core.json keeps the frontend's
  # pinned core options; build.json/license are unchanged).
  link_core() {
    rm -f /work/EmulatorJS/data/cores/"$name"-*wasm.data
    echo "    link"
    (
      cd "$RA/emulatorjs"
      rm -f ./*.bc
      cp "$STAGE/$name/"*.bc ./
      emmake ./build-emulatorjs.sh --clean --threads
      rm -f ./*.bc
    ) >"$LOGS/$name-link.log" 2>&1 || { echo "!! link failed: $LOGS/$name-link.log" >&2; return 1; }

    base="$name-thread-wasm.data"
    f="/work/EmulatorJS/data/cores/$base"
    [ -f "$f" ] || { echo "!! link produced no $base" >&2; return 1; }
    meta="$(mktemp -d)"
    (cd "$meta" && 7z x -y "/stock/$base" core.json license.txt build.json >/dev/null) || true
    (cd "$meta" && 7z a -t7z "$f" ./* >/dev/null)
    rm -rf "$meta"
    mv "$f" "$OUT/$base"
    echo "    packed $base"
  }

  failed=()
  for want in "$@"; do
    row="$(printf '%s\n' "$CORES_TABLE" | awk -F'|' -v n="$want" '$1 == n')"
    [ -n "$row" ] || { echo "unknown core: $want" >&2; failed+=("$want"); continue; }
    IFS='|' read -r name repo commit buildpath makefile extra builder <<<"$row"
    src="/work/src/$(basename "$repo")"

    [ -f "/stock/$name-thread-wasm.data" ] || { echo "!! $name: no archive in public/cores to replace" >&2; failed+=("$name"); continue; }

    echo "==> $name @ ${commit:0:10} ($builder)"
    if ! {
      { [ -d "$src/.git" ] || git clone --quiet "$repo" "$src"; } &&
      { git -C "$src" fetch --quiet origin || true; } &&
      git -C "$src" checkout --quiet -f "$commit" &&
      git -C "$src" clean -fdxq &&
      # Not fatal, as in EmulatorJS/build: mupen64plus_next has a nested
      # submodule (lightning/gnulib) with no URL that it builds fine without.
      { git -C "$src" submodule update --quiet --init --recursive --force ||
        echo "warning: submodule update failed, continuing"; } &&
      { [ "$name" != flycast ] || add_flycast_wasm; } &&
      # Left uncommitted: Azahar's save states only load in a core with the
      # same commit, which it takes from HEAD.
      { [ ! -f "/patches/$name/joetemulator.patch" ] ||
        git -C "$src" apply "/patches/$name/joetemulator.patch"; }
    } >"$LOGS/$name-checkout.log" 2>&1; then
      echo "!! checkout failed: $LOGS/$name-checkout.log" >&2; failed+=("$name"); continue
    fi

    rm -rf "${STAGE:?}/$name"
    mkdir -p "$STAGE/$name"
    build_core && link_core || failed+=("$name")
  done

  if [ ${#failed[@]} -gt 0 ]; then
    echo "!! failed: ${failed[*]}" >&2
    exit 1
  fi
  exit 0
fi

# ── host ─────────────────────────────────────────────────────────────────────
ENGINE="$(command -v podman || command -v docker || true)"
[ -n "$ENGINE" ] || { echo "podman or docker is required" >&2; exit 1; }

if ! "$ENGINE" image inspect "$IMAGE" >/dev/null 2>&1; then
  echo "==> building $IMAGE"
  "$ENGINE" build -t "$IMAGE" --build-arg EMSDK_VERSION="$EMSDK_VERSION" -f "$HERE/Containerfile" "$HERE"
fi

if [ $# -eq 0 ]; then
  set -- $(printf '%s\n' "$CORES_TABLE" | awk -F'|' 'NF > 1 {print $1}')
fi

mkdir -p "$WORK/out" "$WORK/backup"
rm -f "$WORK/out/"*.data "$WORK/out/"*.zip

status=0
"$ENGINE" run --rm \
  -v "$WORK:/work:z" \
  -v "$HERE:/patches:ro,z" \
  -v "$ROOT/public/cores:/stock:ro,z" \
  -w /work "$IMAGE" bash /patches/build.sh --inside "$@" || status=$?

echo "==> installing into public/cores"
for f in "$WORK/out/"*.data "$WORK/out/"*.zip; do
  [ -f "$f" ] || continue
  base="$(basename "$f")"
  if [ -f "$ROOT/public/cores/$base" ] && [ ! -f "$WORK/backup/$base" ]; then
    cp "$ROOT/public/cores/$base" "$WORK/backup/$base"
  fi
  cp "$f" "$ROOT/public/cores/$base"
  echo "    $base"
done
exit "$status"
