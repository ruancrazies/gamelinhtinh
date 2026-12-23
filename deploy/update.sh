#!/bin/sh
# Runs another version: `update.sh <image tag>`. Also the way back: `update.sh <previous tag>`.
# Backs up first, replaces one shard at a time, and puts the old tag back if a shard does not come up.
set -eu
cd "$(dirname "$0")"
tag="$1"
old="$(sed -n 's/^IMAGE_TAG=//p' .env)"

set_tag() { sed -i "s|^IMAGE_TAG=.*|IMAGE_TAG=$1|" .env; }
start() {
  # --wait fails when a container does not become healthy.
  for service in hub-1 east-1; do docker compose up -d --no-build --no-deps --wait --wait-timeout 120 "$service" || return 1; done
  docker compose up -d --no-build --remove-orphans
}

set_tag "$tag"
# Without a registry the images were built on this machine.
if grep -q '^IMAGE_PREFIX=.' .env; then docker compose pull hub-1 web || { set_tag "$old"; exit 1; }; fi
docker compose up -d --no-build --wait postgres
docker compose run --rm --entrypoint sh backup /backup.sh once
if start; then
  echo "running $tag (previous: $old)"
else
  echo "version $tag did not start, going back to $old" >&2
  docker compose logs --tail 50 hub-1 east-1 >&2
  set_tag "$old"
  start
  exit 1
fi
