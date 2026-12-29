#!/data/data/app.nasven/files/usr/bin/bash
# APT passes the verified local archive paths on stdin before invoking dpkg.
set -euo pipefail
export LC_ALL=C
while IFS= read -r archive; do
    [[ -n "$archive" ]] || continue
    [[ "$archive" == *.deb && -f "$archive" ]] || {
        printf 'Nasven APT hook received an invalid archive path: %s\n' "$archive" >&2
        exit 1
    }
    "$PREFIX/bin/nasven-dpkg" --nasven-relocate-in-place "$archive"
done
