#!/usr/bin/env bash
# Essai d'un paquet Linux installé (GitHub Actions, sans écran) : l'application démarre et sert son interface.
#   bash scripts/linux-smoke.sh <commande> [arguments…]
# ex. : `astraviewer` (paquet .deb) ou `release/AstraViewer-x.y.z-x86_64.AppImage --appimage-extract-and-run`.
# Données dans un dossier temporaire, mises à jour coupées, port 5180.
set -u
tmp="$(mktemp -d)"
export ASTRA_HOME="$tmp/home" ASTRA_USER_DATA="$tmp/electron" ASTRA_NO_UPDATE=1
mkdir -p "$ASTRA_HOME"

# Groupe de processus à part (setsid) : arrêté d'un coup à la fin (xvfb, Electron et ses processus).
setsid xvfb-run -a "$@" > "$tmp/app.log" 2>&1 &
pid=$!

ok=0
for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:5180/ -o "$tmp/index.html" 2>/dev/null; then ok=1; break; fi
  if ! kill -0 "$pid" 2>/dev/null; then break; fi
  sleep 1
done

status=1
if [ "$ok" = 1 ] && grep -q 'AstraViewer' "$tmp/index.html" && curl -fsS http://127.0.0.1:5180/api/library/planet > /dev/null; then
  echo "OK : l'application répond (interface et bibliothèque)."
  status=0
else
  echo "ÉCHEC : l'application ne répond pas. Journal :"
fi
tail -40 "$tmp/app.log"
# Journal de l'application (la console y est redirigée).
find "$tmp" "$HOME/.config" -name astraviewer.log -exec tail -40 {} \; 2>/dev/null

# Arrêt de l'application et de xvfb.
kill -- "-$pid" 2>/dev/null
sleep 2
exit "$status"
