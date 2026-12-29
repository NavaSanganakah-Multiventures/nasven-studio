# Nasven Studio for Android — embedded preview

Install on a 64-bit ARM device running Android 8 or later in the primary profile. Open Nasven Studio and tap **Set up & open Studio**. Stay online until Node.js and Git finish installing from the signed Termux repository. Subsequent launches reuse the workspace. Android may restrict background processes. The ongoing notification returns to Studio. Use Back and **Stop runtime** to shut it down.

This build uses the official [Termux bootstrap](https://github.com/termux/termux-packages/releases/tag/bootstrap-2026.12.27-r1%2Bapt.android-7) inside the application. It needs neither another Termux installation nor permission to send it commands. It does not share files with preview 1.x. Back up projects before uninstalling. External storage integration and migration from other apps are not included.

The embedded Bash shell runs the server and its terminal commands. The built-in Demo agent can run `Use plugin_project_map`. Configure a tool-capable model for AI coding. **Speak** uses the phone's Android speech recognizer and asks for microphone permission. If permission was permanently blocked, use the app settings prompt. Speech recognition may use an online service; keyboard dictation remains a fallback. No offline model is bundled.

For Gemini, use **Test Model & Tools** in Settings after selecting a model. It fetches the key's live model list and sends a small generation request with the same tool declarations used in chat, which may consume API quota. Pick a model ID from the live list if the selected one is rejected. The test does not reveal the API key in its result.

### Compatibility

The APK targets API 28 to support execution of the private Termux toolchain, so Android may display an older target warning. It is a sideloading preview. The app.nasven ID must remain the same byte length as com.termux. Bootstrap paths and locally installed copies of APT-verified packages use this private prefix. Use apt or pkg for additional compatible packages. Direct installation of unrelocated .deb files is unsupported.

### Build on Linux

Install Node 22+, Python 3.11+, Java 21, Android SDK platform 35 and build tools 35.0.0, GNU tar, zip, openssl and dpkg-deb. Set ANDROID_HOME to your SDK and run these commands in the repository root.

```bash
npm ci --ignore-scripts --no-audit --no-fund
export OUT="$(mktemp -d)"
export BOOTSTRAP="$OUT/bootstrap-aarch64.zip"
export INSTALLER="$OUT/studio.sh"
curl -fL 'https://github.com/termux/termux-packages/releases/download/bootstrap-2026.12.27-r1%2Bapt.android-7/bootstrap-aarch64.zip' -o "$BOOTSTRAP"
bash scripts/termux/package.sh "$INSTALLER"
bash android/embedded/build.sh
cd android/embedded
bash tests/check-packages.sh
python3 tests/backend.py "$OUT/assets"
java -m jdk.compiler/com.sun.tools.javac.Main -d "$OUT/check" Bootstrap.java tests/Check.java
java -cp "$OUT/check" app.nasven.Check "$OUT" "$OUT/assets/termux.zip"
```

The build checks the pinned SHA-256 from the upstream release. Keep OUT private. Local builds without signing variables create a temporary preview key. GitHub Actions now requires a persistent signing key and fails before building if either secret is missing. Its artifacts include `signing-status.txt`.

For upgradeable GitHub builds, create a private PKCS12 signing key with alias `nasven`, keep a secure backup of the key and password, then set repository Actions secrets `NASVEN_ANDROID_KEYSTORE_BASE64` (base64 of the PKCS12 file) and `NASVEN_ANDROID_KEYSTORE_PASSWORD`. The workflow validates the key, signs subsequent APKs with it, and assigns an increasing Android version code. Never rotate or delete this key: Android accepts an in-place update only when the package ID and signing certificate match and the version code increases. Existing temporary-key APKs require one uninstall before installing the first persistently signed APK; back up projects first. Never commit the key or password.

Termux licenses are retained under share/doc and share/LICENSES. Review upstream licenses and corresponding source requirements before public distribution.

Host tests cover package relocation, extraction and the server. Verify installation, repository access, Git, a demo task and restart on real ARM64 hardware before production use.
