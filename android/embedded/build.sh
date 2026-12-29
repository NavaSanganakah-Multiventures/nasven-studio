#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=${OUT:?Private build directory}
bt="${ANDROID_HOME:?}/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
mkdir -p "$out"/{classes,res/drawable-nodpi,res/xml,assets,dex}
cp ../build/icon.png "$out/res/drawable-nodpi/icon.png"
cp network.xml "$out/res/xml/"
cp embedded/AndroidManifest.xml "$out/AndroidManifest.xml"
if [[ -n "${NASVEN_VERSION_CODE:-}" ]]; then
  [[ "$NASVEN_VERSION_CODE" =~ ^[0-9]+$ ]] && (( NASVEN_VERSION_CODE > 3 && NASVEN_VERSION_CODE <= 2100000000 )) || { echo 'Invalid Android version code' >&2; exit 1; }
  version_code=$NASVEN_VERSION_CODE
  sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$version_code\"/" "$out/AndroidManifest.xml"
elif [[ -n "${GITHUB_RUN_NUMBER:-}" ]]; then
  [[ "$GITHUB_RUN_NUMBER" =~ ^[0-9]+$ ]] || { echo 'Invalid Android build number' >&2; exit 1; }
  version_code=$((1000 + GITHUB_RUN_NUMBER))
  sed -i "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$version_code\"/" "$out/AndroidManifest.xml"
fi
python3 embedded/bootstrap.py "${BOOTSTRAP:?}" "$out/assets/termux.zip"
sha256sum "$BOOTSTRAP" embedded/bootstrap.py embedded/dpkg.sh embedded/prepare-debs.sh | cut -d' ' -f1 | sha256sum | cut -d' ' -f1 > "$out/assets/bootstrap.id"
offset=$(awk '/^__NASVEN_ARCHIVE__$/ {print NR+1;exit}' "${INSTALLER:?}")
tail -n +"$offset" "$INSTALLER" > "$out/assets/studio.tar.gz"
tar -tzf "$out/assets/studio.tar.gz" >/dev/null
cp embedded/{main.mjs,setup.sh} "$out/assets/"
"$bt/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest "$out/AndroidManifest.xml" -A "$out/assets" -0 zip -0 gz -o "$out/app.apk" "$out/res.zip"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -bootclasspath "$bt/core-lambda-stubs.jar:$jar" -d "$out/classes" embedded/*.java
cd "$out"
java -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --lib "$jar" --min-api 26 --output dex classes/app/nasven/*.class
(cd dex && zip -q ../app.apk classes.dex)
"$bt/zipalign" -f 4 app.apk aligned.apk
if [[ -n "${NASVEN_SIGNING_KEYSTORE:-}" && -n "${NASVEN_SIGNING_PASSWORD_FILE:-}" ]]; then
  test -s "$NASVEN_SIGNING_KEYSTORE"
  test -s "$NASVEN_SIGNING_PASSWORD_FILE"
  signing_keystore="$NASVEN_SIGNING_KEYSTORE"
  signing_password="$NASVEN_SIGNING_PASSWORD_FILE"
  printf 'Persistent signing key configured.\n' > signing-status.txt
else
  [[ -z "${NASVEN_SIGNING_KEYSTORE:-}" && -z "${NASVEN_SIGNING_PASSWORD_FILE:-}" ]] || { echo 'Incomplete Android signing configuration' >&2; exit 1; }
  umask 077
  openssl rand -hex 24 > pass
  keytool -genkeypair -keystore preview.p12 -storepass:file pass -alias nasven -keyalg RSA -keysize 3072 -validity 3650 -dname 'CN=Nasven Embedded Preview'
  signing_keystore=preview.p12
  signing_password=pass
  printf 'Temporary preview key. This APK cannot update a differently signed build. Back up data before uninstalling.\n' > signing-status.txt
fi
java -jar "$bt/lib/apksigner.jar" sign --ks "$signing_keystore" --ks-pass "file:$signing_password" --ks-key-alias nasven --out Nasven-Embedded.apk aligned.apk
java -jar "$bt/lib/apksigner.jar" verify --verbose --print-certs Nasven-Embedded.apk
