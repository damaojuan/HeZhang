#!/usr/bin/env bash
# Universal, ad-hoc signed developer build. Does not publish a release.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" = Darwin ]] || { echo 'Run on macOS.' >&2; exit 1; }
mode="${1:---check}"
case "$mode" in --check|--package) ;; *) echo 'Use --check or --package.' >&2; exit 1;; esac
export LC_ALL=en_US.UTF-8
umask 022
[[ ! -L work && ! -L work/macos ]] || exit 1
mkdir -p work/macos
job="$(mktemp -d "$PWD/work/macos/build.XXXXXXXX")"
stage="$job/disk"
app="$stage/合账本.app"
contents="$app/Contents"
payload="$contents/Resources"
product="$contents/MacOS/HeZhang"
mkdir -p "$payload" "$contents/MacOS" "$job/HeZhang.iconset"
export TMPDIR="$job/"
version=$(node -p "require('./package.json').version")
test "$version" = "$(/usr/libexec/PlistBuddy -c 'Print CFBundleShortVersionString' macos/Info.plist)"
plutil -lint macos/Info.plist

# Fetch a fixed build tool only if an existing verified binary wasn't supplied.
# Do not run npm install or dependency lifecycle scripts in the application.
if [[ -z "${ESBUILD_BINARY_PATH:-}" ]]; then
  case "$(uname -m)" in
    arm64)
      cpu=arm64
      sha='n4KqkOQrraxHJcgjM1RvwbigfQKIKJVpM7xp+KsxiyUSrRdIXnt73VhrPAx0fV44hgfmIVKjxMN9J1t5jySVkw=='
      ;;
    x86_64)
      cpu=x64
      sha='uq6suIWYP37qzGddBKPw5QEQPi6HiLGsO7UmkpfyaYNQ3D+rN6w6WfwH+nuqcGXWvawGwxOEroO4YGnFh95azw=='
      ;;
    *) exit 1 ;;
  esac
  archive="$job/esbuild.tgz"
  curl --fail --silent --show-error --proto '=https' --retry 3 --max-time 100 \
    "https://registry.npmjs.org/@esbuild/darwin-$cpu/-/darwin-$cpu-0.28.2.tgz" -o "$archive"
  test "$sha" = "$(openssl dgst -sha512 -binary "$archive" | openssl base64 -A)"
  tar -xzf "$archive" -C "$job" package/bin/esbuild
  export ESBUILD_BINARY_PATH="$job/package/bin/esbuild"
fi
node macos/build-ui.mjs "$payload/ui"
cp macos/Info.plist "$contents/"
cp templates/银行卡流水模板.xlsx macos/SelfCheck.js macos/先读我.txt "$payload/"
test "$(shasum -a 256 "$payload/银行卡流水模板.xlsx" | cut -d' ' -f1)" = '57edb795b216a84afddb75ddb35a45688e57b09c9096a65212c9f6b6199ace15'
mkdir "$payload/licenses"
cp licenses/{PDFjs,ZipJS,Lucide}.txt "$payload/licenses/"
cp ui/vendor/pdf/cmaps/LICENSE "$payload/licenses/CMAP.txt"
cp ui/vendor/pdf/standard_fonts/LICENSE_* "$payload/licenses/"
xcrun swift macos/Icon.swift "$job/HeZhang.iconset"
iconutil -c icns "$job/HeZhang.iconset" -o "$payload/HeZhang.icns"

sources=(macos/{main,Menu,LocalFiles,Vault,Recognition,StatementPDF,Bridge,Diagnostics}.swift)
sdk=$(xcrun --sdk macosx --show-sdk-path)
for arch in arm64 x86_64; do
  echo "Building $arch desktop client"
  xcrun swiftc -swift-version 5 -sdk "$sdk" -target "$arch-apple-macosx14.0" \
    -O -whole-module-optimization -module-name HeZhang -framework AppKit -framework WebKit \
    -framework Security -framework CryptoKit -framework PDFKit -framework Vision -framework ImageIO -framework UniformTypeIdentifiers \
    "${sources[@]}" -o "$job/$arch"
done
xcrun lipo -create "$job/arm64" "$job/x86_64" -output "$product"
chmod 755 "$product"
xcrun lipo "$product" -verify_arch arm64 x86_64
xcrun lipo -info "$product"
codesign --force --sign - --timestamp=none --options runtime "$app"
codesign --verify --strict --verbose=2 "$app"

check_app() {
  local exe="$1/Contents/MacOS/HeZhang"
  local extra=()
  if [[ "${GITHUB_ACTIONS:-}" == "true" ]]; then extra=(--keychain); fi
  # A watchdog also covers startup, native APIs and the AppKit event loop.
  node --input-type=module - "$exe" ${extra[@]+"${extra[@]}"} <<'JS'
import {spawnSync} from 'node:child_process';
import {backupFixture,cmbPdfFixture} from './macos/fixture.mjs';
const env={...process.env, HEZHANG_TEST_ARCHIVE:await backupFixture(),HEZHANG_TEST_PDF:cmbPdfFixture().toString('base64')};
const task=spawnSync(process.argv[2],['--check',...process.argv.slice(3)],{env,encoding:'utf8',timeout:125000,killSignal:'SIGKILL'});
if(task.stdout)process.stdout.write(task.stdout);
if(task.stderr)process.stderr.write(task.stderr);
if(task.error)console.error(task.error.message);
if(task.status!==0||!task.stdout?.includes('CMB PDF file and inbox OK')||!task.stdout?.includes('HeZhang Mac check PASS')||!task.stdout?.includes('Portable encrypted backup preview'))process.exit(1);
JS
}
check_app "$app"
if [[ "$mode" = --check ]]; then
  echo "Tested $app"
  exit 0
fi
cp macos/先读我.txt "$stage/"
ln -s /Applications "$stage/Applications"
dmg="$PWD/work/macos/HeZhang-macOS-universal.dmg"
[[ ! -e "$dmg" && ! -L "$dmg" ]] || { echo "An image already exists. Keep it in a different folder before rebuilding." >&2; exit 1; }
hdiutil create -quiet -format UDZO -fs HFS+ -volname "合账本 $version" -srcfolder "$stage" "$job/HeZhang.dmg"
hdiutil verify -quiet "$job/HeZhang.dmg"
mount="$job/mounted"
mkdir "$mount"
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$mount" "$job/HeZhang.dmg"
trap 'hdiutil detach -quiet "$mount" || true' EXIT
test -L "$mount/Applications"
codesign --verify --strict --verbose=2 "$mount/合账本.app"
xcrun lipo "$mount/合账本.app/Contents/MacOS/HeZhang" -verify_arch arm64 x86_64
check_app "$mount/合账本.app"
hdiutil detach -quiet "$mount"
trap - EXIT
cp -n "$job/HeZhang.dmg" "$dmg"
shasum -a 256 "$dmg"
