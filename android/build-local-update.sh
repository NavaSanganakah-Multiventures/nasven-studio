#!/usr/bin/env bash
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
cd "$repo"
signing_dir=${NASVEN_LOCAL_SIGNING_DIR:-"$repo/../.nasven-android-signing"}
keystore="$signing_dir/nasven.p12"
password_file="$signing_dir/password"
if [[ ! -s "$keystore" || ! -s "$password_file" ]]; then
  echo "Local signing key missing in $signing_dir. Restore the original key and password before building an update." >&2
  exit 1
fi
[[ -d "$signing_dir" && ! -L "$signing_dir" ]] || { echo 'Invalid signing directory' >&2; exit 1; }
keytool -list -storetype PKCS12 -keystore "$keystore" -storepass:file "$password_file" -alias nasven >/dev/null

export ANDROID_HOME=${ANDROID_HOME:-"$repo/../apkbuild"}
export NPM_CONFIG_CACHE=${NPM_CONFIG_CACHE:-"$repo/../.npm-cache"}
[[ -f "$ANDROID_HOME/platforms/android-35/android.jar" && -f "$ANDROID_HOME/build-tools/35.0.0/lib/apksigner.jar" ]] || { echo 'Android SDK platform and build tools 35.0.0 are required' >&2; exit 1; }
export NASVEN_SIGNING_KEYSTORE="$keystore"
export NASVEN_SIGNING_PASSWORD_FILE="$password_file"
export OUT=$(mktemp -d)
trap 'rm -rf -- "$OUT"' EXIT
export INSTALLER="$OUT/studio.sh"
export BOOTSTRAP=${BOOTSTRAP:-"$repo/../apkbuild/bootstrap.zip"}
if [[ ! -f "$BOOTSTRAP" ]]; then
  BOOTSTRAP="$OUT/bootstrap-aarch64.zip"
  export BOOTSTRAP
  curl -fL --retry 3 'https://github.com/termux/termux-packages/releases/download/bootstrap-2026.12.27-r1%2Bapt.android-7/bootstrap-aarch64.zip' -o "$BOOTSTRAP"
fi

# Android accepts updates only with the same certificate and a higher version code.
# Epoch seconds stay below Android's maximum version code until 2036.
state="$signing_dir/last-version-code"
now=$(date +%s)
previous=3
if [[ -f "$state" ]]; then read -r previous < "$state"; fi
[[ "$previous" =~ ^[0-9]+$ ]] || { echo 'Invalid saved version code' >&2; exit 1; }
export NASVEN_VERSION_CODE=$((now > previous ? now : previous + 1))
(( NASVEN_VERSION_CODE <= 2100000000 )) || { echo 'Android version code limit reached' >&2; exit 1; }

bash scripts/termux/package.sh "$INSTALLER"
bash android/embedded/build.sh
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify "$OUT/Nasven-Embedded.apk"
mkdir -p release
cp "$OUT/Nasven-Embedded.apk" "release/Nasven-Studio-Update-$NASVEN_VERSION_CODE.apk"
printf '%s\n' "$NASVEN_VERSION_CODE" > "$state"
echo "Update APK: $repo/release/Nasven-Studio-Update-$NASVEN_VERSION_CODE.apk"
echo "Version code: $NASVEN_VERSION_CODE"
