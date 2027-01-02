#!/usr/bin/env bash
# Put one small file at tiles/<name> on gh-pages, keeping everything else as it is (without downloading it).
#   TOKEN=... bash tools/world/publish-json.sh world.json path/to/world.json
set -euo pipefail
name="$1"; file="$(cd "$(dirname "$2")" && pwd)/$(basename "$2")"
repo="${REPO_URL:-https://x-access-token:${TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
work="$(mktemp -d)"; cd "$work"; git init -q
git fetch -q --depth=1 --filter=blob:none "$repo" +gh-pages:refs/remotes/origin/gh-pages
blob="$(git hash-object -w "$file")"
tiles="$( (git ls-tree refs/remotes/origin/gh-pages:tiles 2>/dev/null || true) | grep -v $'\t'"$name"'$' ; printf '100644 blob %s\t%s\n' "$blob" "$name")"
tiles_tree="$(printf '%s\n' "$tiles" | grep . | git mktree --missing)"
root="$(git ls-tree refs/remotes/origin/gh-pages | grep -v $'\ttiles$'; printf '040000 tree %s\ttiles\n' "$tiles_tree")"
tree="$(printf '%s\n' "$root" | git mktree --missing)"
commit="$(git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit-tree "$tree" -m "tiles/$name")"
git push -q -f "$repo" "$commit:refs/heads/gh-pages"
echo "Published tiles/$name"
