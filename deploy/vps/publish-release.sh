#!/usr/bin/env bash
# Puts exactly what the server needs (client, server, deploy + a version note) as one new commit on "production".
# Runs in GitHub Actions after the tests of main passed.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
SHA="$(git rev-parse HEAD)"
export GIT_AUTHOR_NAME="ERP release" GIT_AUTHOR_EMAIL="actions@github.com" GIT_COMMITTER_NAME="ERP release" GIT_COMMITTER_EMAIL="actions@github.com"
GIT_INDEX_FILE="$(mktemp -u)"; export GIT_INDEX_FILE
git read-tree --empty
for d in client server deploy; do git read-tree --prefix="$d/" "HEAD:$d"; done
blob="$(echo "$SHA" | git hash-object -w --stdin)"
git update-index --add --cacheinfo "100644,$blob,server/VERSION"
tree="$(git write-tree)"
parent=()
if git fetch -q origin production 2>/dev/null; then parent=(-p FETCH_HEAD); fi
commit="$(git commit-tree "$tree" "${parent[@]}" -m "Release ${SHA:0:7}: $(git log -1 --format=%s)")"
git push -q origin "$commit:refs/heads/production"
echo "Published ${SHA:0:7} to production. The server installs it within a few minutes."
