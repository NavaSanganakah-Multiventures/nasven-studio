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
bin="$root/mock/data/data/com.termux/files/usr/bin"
printf 'abc\0/data/data/com.termux/files/usr/bin/bash\0' > "$bin/tool"
chmod +x "$bin/tool"
ln -s /data/data/com.termux/files/usr/bin/tool "$bin/link"
chmod 755 "$root/mock/DEBIAN"
dpkg-deb -b "$root/mock" "$root/tool.deb"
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
