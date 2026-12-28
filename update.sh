#!/usr/bin/env bash
# Updates the panel and AmneziaWG: gets the newest code and tags, builds an image and
# restarts the container. If the new one does not become healthy, the old one is put back.
#
#   ./update.sh           update
#   ./update.sh --check   only show what is new
set -euo pipefail
cd "$(dirname "$0")"

IMAGE=amneziawg-server
CONTAINER=amnezia-web-ui
MAJOR=3     # a new major version can change the protocol, so moving to one is a manual decision

newest() {
    local tags
    tags=$(git ls-remote --tags --refs "https://github.com/amnezia-vpn/$1.git" | sed 's|.*refs/tags/||' | grep -E '^v[0-9]+(\.[0-9]+)*$' | sort -V)
    [ "$(tail -n1 <<<"$tags" | cut -d. -f1)" = "v$MAJOR" ] || echo "Note: $1 has a newer major version, $(tail -n1 <<<"$tags"). Staying on v$MAJOR." >&2
    grep "^v$MAJOR\." <<<"$tags" | tail -n1
}

healthy() {
    for _ in $(seq 1 60); do
        case $(docker inspect -f '{{.State.Health.Status}}' "$CONTAINER" 2>/dev/null) in
            healthy) return 0 ;;
            unhealthy) return 1 ;;
        esac
        sleep 2
    done
    return 1
}

AWG_GO_REF=$(newest amneziawg-go)
AWG_TOOLS_REF=$(newest amneziawg-tools)
[ -n "$AWG_GO_REF" ] && [ -n "$AWG_TOOLS_REF" ] || { echo "Could not read the AmneziaWG versions from GitHub."; exit 1; }
export AWG_GO_REF AWG_TOOLS_REF

if [ "${1:-}" = --check ]; then
    echo "Newest:  amneziawg-go $AWG_GO_REF, amneziawg-tools $AWG_TOOLS_REF"
    echo "Running: $(docker exec "$CONTAINER" sh -c 'amneziawg-go --version | head -n1; awg --version' 2>/dev/null | tr '\n' ' ' || true)"
    git fetch --quiet
    echo "Panel:   $(git rev-list --count 'HEAD..@{upstream}' 2>/dev/null || echo '?') new commits"
    exit
fi

if [ "${1:-}" != --pulled ]; then
    git pull --ff-only
    exec ./update.sh --pulled     # the pull may have replaced this script
fi

[ -f .env ] || { echo "There is no .env file. Copy .env.example to .env and set the password first."; exit 1; }

echo "Building with amneziawg-go $AWG_GO_REF and amneziawg-tools $AWG_TOOLS_REF"
previous=$(docker image inspect -f '{{.Id}}' "$IMAGE:latest" 2>/dev/null || true)
docker compose build      # the running container is not touched if this fails
[ -z "$previous" ] || docker tag "$previous" "$IMAGE:previous"

docker compose up -d
echo "Waiting for the panel to come up"
if healthy; then
    echo "Done. Clients reconnect by themselves, usually within a minute."
    exit
fi

echo "The new version did not become healthy. Its last log lines:"
docker logs --tail 30 "$CONTAINER" 2>&1 || true
if [ -n "$previous" ]; then
    echo "Going back to the previous version"
    docker tag "$previous" "$IMAGE:latest"
    docker compose up -d
    healthy && echo "The previous version is running again." || echo "The previous version did not come up either."
fi
exit 1
