#!/data/data/app.nasven/files/usr/bin/bash
# apt has verified each original deb before dispatch. Only relocate local copies.
set -euo pipefail
export LC_ALL=C
in_place=false
if [[ "${1:-}" == --nasven-relocate-in-place ]]; then
    in_place=true
    shift
fi
tmp=''
current_package=''
cleanup() { if [[ -n "$tmp" ]]; then rm -rf -- "$tmp"; fi; }
trap cleanup EXIT
trap 'printf "Nasven package relocation failed for %s at line %s (status %s)\n" "$current_package" "$LINENO" "$?" >&2' ERR
args=()
printf 'Nasven dpkg invocation:' >&2
printf ' <%q>' "$@" >&2
printf '\n' >&2
for arg in "$@"; do
    if [[ "$arg" != *.deb ]]; then args+=("$arg"); continue; fi
    current_package="$arg"
    if [[ ! -f "$arg" ]]; then
        printf 'Nasven cannot read package archive: %s\n' "$arg" >&2
        exit 1
    fi
    printf 'Nasven relocating package: %s\n' "$arg" >&2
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
    # Text rewriting can replace a maintainer script with a 0644 file.
    # dpkg-deb requires every executable control script to keep executable bits.
    for script in preinst postinst prerm postrm config; do
        if [[ -f "$dir/DEBIAN/$script" ]]; then chmod 755 "$dir/DEBIAN/$script"; fi
    done
    dest="$tmp/${arg##*/}"
    dpkg-deb -Zgzip -z1 -b "$dir" "$dest" >&2
    if dpkg-deb --contents "$dest" | grep -F '/data/data/com.termux/'; then
        printf 'Nasven found old package path after relocation: %s\n' "$arg" >&2
        exit 1
    fi
    rm -rf -- "$dir"
    if "$in_place"; then
        mv -f -- "$dest" "$arg"
    else
        args+=("$dest")
    fi
done
if "$in_place"; then exit 0; fi
if [[ -n "$tmp" ]]; then printf 'Nasven passing relocated archives to dpkg.\n' >&2; fi
if [[ -z "$tmp" ]]; then exec "$PREFIX/bin/dpkg" "${args[@]}"; fi
"$PREFIX/bin/dpkg" "${args[@]}"
