#!/usr/bin/env bash
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf -- "$root"' EXIT
export PREFIX="$root/prefix" TMPDIR="$root"
mkdir -p "$PREFIX/bin" "$root/mock"/{DEBIAN,data/data/com.termux/files/usr/bin}
cat > "$root/mock/DEBIAN/control" <<'CONTROL'
Package: nasven-test
Version: 1
Architecture: all
Maintainer: Studio <test@example.org>
Description: Test relocation
CONTROL
cat > "$root/mock/DEBIAN/preinst" <<'SCRIPT'
#!/bin/sh
# /data/data/com.termux/files/usr/bin/sh
exit 0
SCRIPT
chmod 755 "$root/mock/DEBIAN/preinst"
bin="$root/mock/data/data/com.termux/files/usr/bin"
printf 'abc\0/data/data/com.termux/files/usr/bin/bash\0' > "$bin/tool"
chmod +x "$bin/tool"
ln -s /data/data/com.termux/files/usr/bin/tool "$bin/link"
chmod 755 "$root/mock/DEBIAN"
dpkg-deb -b "$root/mock" "$root/tool.deb"
export REAL_DPKG_DEB=$(command -v dpkg-deb)
mkdir -p "$root/shims"
cat > "$root/shims/dpkg-deb" <<'SHIM'
#!/usr/bin/env bash
"$REAL_DPKG_DEB" "$@"
if [[ "${1:-}" == -R && -f "$3/DEBIAN/preinst" ]]; then
  chmod 644 "$3/DEBIAN/preinst"
fi
SHIM
chmod +x "$root/shims/dpkg-deb"
export PATH="$root/shims:$PATH"
cat > "$PREFIX/bin/dpkg" <<'MOCK'
#!/usr/bin/env bash
set -eu
test "$1" = --unpack
dpkg-deb -x "$2" "$TMPDIR/result"
bin="$TMPDIR/result/data/data/app.nasven/files/usr/bin"
test -x "$bin/tool"
test "$(readlink "$bin/link")" = /data/data/app.nasven/files/usr/bin/tool
printf 'abc\0/data/data/app.nasven/files/usr/bin/bash\0' | cmp - "$bin/tool"
MOCK
chmod +x "$PREFIX/bin/dpkg"
sha256sum "$root/tool.deb" > "$root/digest"
bash dpkg.sh --unpack "$root/tool.deb"
sha256sum -c "$root/digest"
export NASVEN_DPKG_SOURCE="$PWD/dpkg.sh"
cat > "$PREFIX/bin/nasven-dpkg" <<'SHIM'
#!/usr/bin/env bash
exec bash "$NASVEN_DPKG_SOURCE" "$@"
SHIM
chmod +x "$PREFIX/bin/nasven-dpkg"
printf '%s\n' "$root/tool.deb" | bash prepare-debs.sh
if sha256sum -c "$root/digest" >/dev/null 2>&1; then
  echo 'APT hook left the original Termux archive unchanged' >&2
  exit 1
fi
dpkg-deb -x "$root/tool.deb" "$root/prepared"
dpkg-deb -e "$root/tool.deb" "$root/control"
test -x "$root/control/preinst"
! grep -q /data/data/com.termux "$root/control/preinst"
test -x "$root/prepared/data/data/app.nasven/files/usr/bin/tool"
test ! -e "$root/prepared/data/data/com.termux"
