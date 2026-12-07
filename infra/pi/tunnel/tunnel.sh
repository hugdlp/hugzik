#!/bin/sh
# Ouvre (et rouvre) le tunnel inverse : le port REMOTE_PORT de la passerelle VPS renvoie vers TARGET.
set -u
cp /keys/id_ed25519 /tmp/key && chmod 600 /tmp/key
while true; do
  echo "[tunnel] connexion a tunnel@${VPS_HOST}:${VPS_PORT}"
  ssh -N -i /tmp/key -p "${VPS_PORT}" \
    -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile=/tmp/known_hosts \
    -o ServerAliveInterval=20 -o ServerAliveCountMax=3 -o ExitOnForwardFailure=yes \
    -R "0.0.0.0:${REMOTE_PORT}:${TARGET}" "tunnel@${VPS_HOST}"
  echo "[tunnel] coupe, nouvel essai dans 5 s"
  sleep 5
done
