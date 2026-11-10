#!/usr/bin/env bash
# Essai de l'image Docker du service (GitHub Actions, ou en local avec Docker) :
#   scripts/docker-smoke.sh <image> <identifiant de compilation attendu>
# Base factice (injoignable) : on vérifie le démarrage, ce qui est servi, l'absence de secrets et
# l'arrêt propre au vrai signal SIGTERM (que Windows ne sait pas envoyer).
set -euo pipefail
IMAGE="$1"
BUILD="$2"
NAME="astra-smoke-$$"
PORT=18080
fail() { echo "ÉCHEC : $*"; docker logs "$NAME" 2>&1 | tail -20 || true; docker rm -f "$NAME" >/dev/null 2>&1 || true; exit 1; }

docker run -d --name "$NAME" -p "$PORT:8080" \
  -e SUPABASE_URL=http://127.0.0.1:9 -e SUPABASE_PUBLISHABLE_KEY=sb_publishable_factice -e SUPABASE_SECRET_KEY=sb_secret_factice \
  -e SHUTDOWN_ANNOUNCE_SECONDS=1 -e SHUTDOWN_GRACE_SECONDS=10 "$IMAGE" >/dev/null

for i in $(seq 1 30); do curl -s -o /dev/null "http://localhost:$PORT/healthz" && break; sleep 1; done
# Base injoignable : le serveur répond, mais se dit pas prêt.
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/healthz")" = 503 ] || fail "/healthz devrait répondre 503 sans base"
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://localhost:$PORT/api/library/star")" = 401 ] || fail "l'API devrait exiger une connexion"
curl -sI "http://localhost:$PORT/" | grep -qi '^cache-control: no-cache' || fail "index.html devrait être en no-cache"
curl -sI "http://localhost:$PORT/" | grep -qi "^content-security-policy: .*script-src 'self'" || fail "la politique de contenu manque"
curl -sI "http://localhost:$PORT/" | grep -qi '^strict-transport-security: ' || fail "HSTS manque"
ASSET=$(curl -s "http://localhost:$PORT/" | grep -o '/assets/[^"]*\.js' | head -1)
[ -n "$ASSET" ] || fail "aucun fichier compilé dans index.html"
curl -sI "http://localhost:$PORT$ASSET" | grep -qi 'immutable' || fail "$ASSET devrait être gardé en cache"
curl -s "http://localhost:$PORT/version.json" | grep -q "\"$BUILD\"" || fail "version.json devrait porter $BUILD"

# Rien d'autre que le serveur et l'interface, et pas de secret.
[ "$(docker exec "$NAME" id -u)" != 0 ] || fail "le serveur ne doit pas tourner en root"
[ "$(docker exec "$NAME" ls /app | tr '\n' ' ')" = "dist server " ] || fail "contenu inattendu dans /app : $(docker exec "$NAME" ls /app)"
LEAK=$(docker exec "$NAME" sh -c "find / -xdev \( -name '.env' -o -name '.env.*' -o -name 'keys.json' -o -path '*/library/*' \) 2>/dev/null | grep -v '^/proc' || true")
[ -z "$LEAK" ] || fail "fichiers à ne pas livrer : $LEAK"

# Arrêt propre : SIGTERM (comme un hébergeur), sortie normale après l'annonce.
START=$(date +%s)
docker stop -t 20 "$NAME" >/dev/null
ELAPSED=$(( $(date +%s) - START ))
docker logs "$NAME" 2>&1 | grep -q 'SIGTERM reçu' || fail "SIGTERM non reçu par le serveur"
[ "$(docker inspect -f '{{.State.ExitCode}}' "$NAME")" = 0 ] || fail "sortie en erreur après SIGTERM"
[ "$ELAPSED" -lt 15 ] || fail "arrêt trop long (${ELAPSED} s)"
docker rm "$NAME" >/dev/null
echo "Image $IMAGE : tout va bien (arrêt en ${ELAPSED} s)."
