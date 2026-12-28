#!/data/data/app.nasven/files/usr/bin/bash
# apt has verified each original deb before dispatch. Only relocate local copies.
set -euo pipefail
export LC_ALL=C
tmp=''
cleanup() { if [[ -n "$tmp" ]]; then rm -rf -- "$tmp"; fi; }
trap cleanup EXIT
args=()
for arg in "$@"; do
    if [[ "$arg" != *.deb || ! -f "$arg" ]]; then args+=("$arg"); continue; fi
    [[ -n "$tmp" ]] || tmp=$(mktemp -d)
    dir="$tmp/unpacked"
    dpkg-deb -R "$arg" "$dir" >&2
    chmod 755 "$dir/DEBIAN"
    base="$dir/data/data"
    if [[ -d "$base/com.termux" ]]; then
        mv "$base/com.termux" "$base/app.nasven"
    fi
    # Patch absolute prefix references only. Keep archives, keyrings and Java packages intact.
    find "$dir" -type f ! -name '*.jar' ! -name '*.zip' ! -name '*.apk' ! -name '*.dex' ! -name '*.gpg' ! -name '*.whl' \
      -exec sed -i 's|/data/data/com\.termux|/data/data/app.nasven|g' {} +
    while IFS= read -r -d '' link; do
        target=$(readlink "$link")
        if [[ "$target" == /data/data/com.termux/* ]]; then
            ln -sfn "/data/data/app.nasven/${target#/data/data/com.termux/}" "$link"
        fi
    done < <(find "$dir" -type l -print0)
    dest="$tmp/${arg##*/}"
    dpkg-deb -Zgzip -z1 -b "$dir" "$dest" >&2
    rm -rf -- "$dir"
    args+=("$dest")
done
if [[ -z "$tmp" ]]; then exec "$PREFIX/bin/dpkg" "${args[@]}"; fi
"$PREFIX/bin/dpkg" "${args[@]}"
