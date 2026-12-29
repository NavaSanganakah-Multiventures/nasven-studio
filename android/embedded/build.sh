#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
out=${OUT:?Private build directory}
bt="${ANDROID_HOME:?}/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
mkdir -p "$out"/{classes,res/drawable-nodpi,res/xml,assets,dex}
cp ../build/icon.png "$out/res/drawable-nodpi/icon.png"
cp network.xml "$out/res/xml/"
python3 embedded/bootstrap.py "${BOOTSTRAP:?}" "$out/assets/termux.zip"
sha256sum "$BOOTSTRAP" embedded/bootstrap.py embedded/dpkg.sh embedded/prepare-debs.sh | cut -d' ' -f1 | sha256sum | cut -d' ' -f1 > "$out/assets/bootstrap.id"
offset=$(awk '/^__NASVEN_ARCHIVE__$/ {print NR+1;exit}' "${INSTALLER:?}")
tail -n +"$offset" "$INSTALLER" > "$out/assets/studio.tar.gz"
tar -tzf "$out/assets/studio.tar.gz" >/dev/null
cp embedded/{main.mjs,setup.sh} "$out/assets/"
"$bt/aapt2" compile --dir "$out/res" -o "$out/res.zip"
"$bt/aapt2" link -I "$jar" --manifest embedded/AndroidManifest.xml -A "$out/assets" -0 zip -0 gz -o "$out/app.apk" "$out/res.zip"
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -bootclasspath "$bt/core-lambda-stubs.jar:$jar" -d "$out/classes" embedded/*.java
cd "$out"
java -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --lib "$jar" --min-api 26 --output dex classes/app/nasven/*.class
(cd dex && zip -q ../app.apk classes.dex)
"$bt/zipalign" -f 4 app.apk aligned.apk
if [ ! -f preview.p12 ]; then
  umask 077
  openssl rand -hex 24 > pass
  keytool -genkeypair -keystore preview.p12 -storepass:file pass -alias nasven -keyalg RSA -keysize 3072 -validity 3650 -dname 'CN=Nasven Embedded Preview'
fi
java -jar "$bt/lib/apksigner.jar" sign --ks preview.p12 --ks-pass file:pass --out Nasven-Embedded.apk aligned.apk
java -jar "$bt/lib/apksigner.jar" verify --verbose Nasven-Embedded.apk
