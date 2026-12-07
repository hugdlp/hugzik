#!/bin/sh
# Sur le VPS : cree un compte hugzik (ou un nouveau lien avec --reset) et affiche la reponse JSON du cerveau.
#   ./invite.sh julie   |   ./invite.sh julie --reset
set -eu
cd "$(dirname "$0")"
NAME="$1"
case "$NAME" in *[!A-Za-z0-9._-]*|"") echo '{"detail":"nom invalide"}'; exit 0;; esac
A=$(grep ^BRAIN_ADMIN_TOKEN= .env | cut -d= -f2-)
if [ "${2:-}" = "--reset" ]; then
  curl -s -X POST -H "x-admin-token: $A" "https://hugzik.skaterider.ovh/brain/admin/users/$NAME/token"
else
  curl -s -X POST -H "x-admin-token: $A" -H 'content-type: application/json' -d "{\"name\":\"$NAME\"}" https://hugzik.skaterider.ovh/brain/admin/users
fi
