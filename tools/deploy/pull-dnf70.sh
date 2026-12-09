#!/usr/bin/env bash
set -euo pipefail
umask 022

site=/var/www/dnf70
releases=$site/releases
repository=/var/lib/dnf70-deploy/repo.git
branch=refs/heads/deploy/dnf70
origin=https://github.com/dabuniu1234-create/dnf70.git
url=http://127.0.0.1/dnf70

if [[ ! -d "$repository" ]]; then
  git init --bare --quiet "$repository"
fi
fetch_options=()
if ! git --git-dir="$repository" show-ref --verify --quiet "$branch"; then
  fetch_options=(--depth=1)
fi
git --git-dir="$repository" fetch --quiet --no-tags "${fetch_options[@]}" "$origin" "$branch:$branch"
commit=$(git --git-dir="$repository" rev-parse "$branch")
version=$(git --git-dir="$repository" show "$commit:version.txt")
[[ "$version" =~ ^[0-9a-f]{40}$ ]]
target=releases/$commit
previous=$(readlink "$site/current" || true)
if [[ "$previous" == "$target" ]]; then
  exit 0
fi

staging=$(mktemp -d "$releases/.incoming.XXXXXXXX")
link=$site/.next.$$
trap 'rm -rf -- "$staging"; rm -f -- "$link"' EXIT
if [[ ! -d "$site/$target" ]]; then
  git --git-dir="$repository" archive "$commit" | tar -xf - -C "$staging"
  test -s "$staging/index.html"
  test -s "$staging/tuning.json"
  chmod 0755 "$staging"
  mv -T -- "$staging" "$site/$target"
fi

switch_release() {
  ln -s -- "$1" "$link"
  mv -Tf -- "$link" "$site/current"
}

switch_release "$target"
if ! curl --fail --silent --show-error --max-time 10 "$url/" >/dev/null \
  || [[ "$(curl --fail --silent --show-error --max-time 10 "$url/version.txt")" != "$version" ]]; then
  if [[ -n "$previous" ]]; then
    switch_release "$previous"
  else
    rm -- "$site/current"
  fi
  echo "Health check failed for $version" >&2
  exit 1
fi
echo "Deployed source $version from artifact $commit"
