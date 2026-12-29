#!/data/data/app.nasven/files/usr/bin/bash
# apt has verified each original deb before dispatch. Only relocate local copies.
set -euo pipefail
export LC_ALL=C
tmp=''
current_package=''
cleanup() { if [[ -n "$tmp" ]]; then rm -rf -- "$tmp"; fi; }
trap cleanup EXIT
trap 'printf "Nasven package relocation failed for %s at line %s (status %s)\n" "$current_package" "$LINENO" "$?" >&2' ERR
args=()
for arg in "$@"; do
    if [[ "$arg" != *.deb || ! -f "$arg" ]]; then args+=("$arg"); continue; fi
    current_package="$arg"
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
      -exec bash -c 'grep -alFZ /data/data/com.termux "$@" || [[ $? == 1 ]]' _ {} + > "$tmp/matches"
    while IFS= read -r -d '' file; do
        if grep -Iq . "$file"; then
            sed -i 's|/data/data/com\.termux|/data/data/app.nasven|g' "$file"
        else
            # ELF RUNPATHs must move too. Write exactly 10 bytes per match, preserving all other bytes.
            grep -aobF '/data/data/com.termux' "$file" > "$tmp/offsets"
            while IFS=: read -r offset _; do
                printf %s app.nasven | dd of="$file" bs=1 seek="$((offset + 11))" conv=notrunc status=none
            done < "$tmp/offsets"
        fi
    done < "$tmp/matches"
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
