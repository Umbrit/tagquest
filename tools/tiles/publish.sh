#!/usr/bin/env bash
# Publish freshly built tiles (from split.mjs + fonts.sh) to the live site's tiles/ folder on gh-pages.
# The app files on gh-pages are kept exactly as they are; old tile versions are dropped.
#   TOKEN=... bash tools/tiles/publish.sh build/out
set -euo pipefail
src="$(cd "${1:?usage: publish.sh <outDir>}" && pwd)"
repo="${REPO_URL:-https://x-access-token:${TOKEN:-}@github.com/${GITHUB_REPOSITORY:-}.git}"
work="$(mktemp -d)"
cd "$work"
git init -q
git fetch -q --depth=1 --filter=blob:none "$repo" +gh-pages:refs/remotes/origin/gh-pages
# The site's tree without tiles/, then the new tiles added as their own tree.
mkdir -p tiles && cp -r "$src"/. tiles/
git add tiles
tiles_tree="$(git write-tree --prefix=tiles/)"
# keep the world map's pointer (tiles/world.json, from .github/workflows/world.yml)
world="$(git ls-tree refs/remotes/origin/gh-pages:tiles 2>/dev/null | grep $'\tworld.json$' || true)"
if [ -n "$world" ]; then tiles_tree="$( (git ls-tree "$tiles_tree"; echo "$world") | git mktree --missing)"; fi
entries="$(git ls-tree refs/remotes/origin/gh-pages | grep -v $'\ttiles$')"
tree="$(printf '%s\n040000 tree %s\ttiles\n' "$entries" "$tiles_tree" | git mktree --missing)"
commit="$(git -c user.name='github-actions[bot]' -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit-tree "$tree" -m "Map tiles $(jq -r .version tiles/uk.json)")"
git push -f "$repo" "$commit:refs/heads/gh-pages"
echo "Published tiles $(jq -r .version tiles/uk.json)"
