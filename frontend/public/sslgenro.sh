#!/bin/sh
# Gets a certificate from SSLgenro and renews it before it runs out.
# Run it once a day. It does nothing until a new certificate is needed.
#
#   sslgenro [settings file]        (default: /etc/sslgenro.conf)
#   sslgenro --force [settings file]   get a new certificate now
#
# The private key is made on this server and never leaves it.
set -eu
umask 077
PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:$PATH"

FORCE=
if [ "${1:-}" = "--force" ]; then FORCE=1; shift; fi
CONF=${1:-/etc/sslgenro.conf}

say() { echo "sslgenro: $*"; }
die() { echo "sslgenro: $*" >&2; exit 1; }

command -v curl >/dev/null || die "curl is not installed."
command -v openssl >/dev/null || die "openssl is not installed."
[ -r "$CONF" ] || die "Can't read $CONF."

SITE= API_KEY= DOMAINS= WEBROOT= CERT_DIR= RELOAD= PROVIDER=letsencrypt AGREE_TOS=no RENEW_DAYS=20
case $CONF in */*) . "$CONF" ;; *) . "./$CONF" ;; esac

[ -n "$SITE" ] || die "Set SITE in $CONF."
[ -n "$API_KEY" ] || die "Set API_KEY in $CONF."
[ -n "$DOMAINS" ] || die "Set DOMAINS in $CONF."
[ -d "$WEBROOT" ] || die "WEBROOT is not a folder: $WEBROOT"
[ -n "$CERT_DIR" ] || die "Set CERT_DIR in $CONF."
[ "$AGREE_TOS" = yes ] || die "Set AGREE_TOS=yes in $CONF to accept the provider's subscriber agreement."

mkdir -p "$CERT_DIR"
CERT=$CERT_DIR/fullchain.pem
KEY=$CERT_DIR/privkey.pem
LIST=$CERT_DIR/domains.txt
PENDING=$CERT_DIR/reload-needed

reload() {
  [ -e "$PENDING" ] || return 0
  if [ -n "$RELOAD" ]; then
    sh -c "$RELOAD" || die "The new certificate is saved, but this command failed: $RELOAD"
  fi
  rm -f "$PENDING"
}

# A reload that failed last time is tried again even when nothing is due.
reload

NAMES=$(echo "$DOMAINS" | tr ',\n\t' '   ' | tr -s ' ' | sed 's/^ //; s/ $//')
WANT="$PROVIDER $NAMES"
if [ -z "$FORCE" ] && [ -s "$CERT" ] && [ -s "$KEY" ] && [ "$(cat "$LIST" 2>/dev/null)" = "$WANT" ] &&
  openssl x509 -checkend $((RENEW_DAYS * 86400)) -noout -in "$CERT" >/dev/null 2>&1; then
  say "The certificate is still good. Nothing to do."
  exit 0
fi

# Spread scheduled runs out, so everyone doesn't call at the same moment.
if [ ! -t 1 ] && [ -z "$FORCE" ] && [ -z "${NO_WAIT:-}" ]; then
  sleep $(($(od -An -N2 -tu2 /dev/urandom | tr -d ' ') % 300))
fi

TMP=$(mktemp -d)
PROOFS=$WEBROOT/.well-known/acme-challenge
PLACED=
cleanup() {
  for token in $PLACED; do rm -f "$PROOFS/$token"; done
  rm -rf "$TMP"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

# Sends one request. The key goes in through standard input, so it never
# shows up in the list of running programs.
api() {
  method=$1 path=$2
  shift 2
  code=$(printf 'header = "Authorization: Bearer %s"\n' "$API_KEY" |
    curl -sS -K - -X "$method" --max-time 290 -H "Accept: text/plain" \
      -o "$TMP/reply" -w '%{http_code}' "$@" "${SITE%/}/api/v1/$path") || die "Can't reach $SITE."
  case $code in 2*) return 0 ;; *) return 1 ;; esac
}

{
  echo "[req]"
  echo "distinguished_name = dn"
  echo "req_extensions = ext"
  echo "prompt = no"
  echo "[dn]"
  for name in $NAMES; do
    if [ ${#name} -le 64 ]; then echo "CN = $name"; break; fi
  done
  echo "[ext]"
  printf 'subjectAltName = '
  sep=
  for name in $NAMES; do printf '%sDNS:%s' "$sep" "$name"; sep=,; done
  echo
} >"$TMP/csr.conf"
openssl genrsa -out "$TMP/key.pem" 2048 2>/dev/null
openssl req -new -sha256 -config "$TMP/csr.conf" -key "$TMP/key.pem" -out "$TMP/csr.pem" ||
  die "Couldn't prepare the request. Check the names in DOMAINS."

say "Requesting a certificate for $NAMES"
api POST orders --data-urlencode "domains=$NAMES" --data-urlencode "provider=$PROVIDER" \
  --data-urlencode "agreeTos=yes" --data-urlencode "csr@$TMP/csr.pem" || die "$(cat "$TMP/reply")"
ORDER=$(sed -n 's/^ORDER \([0-9a-f-]*\)$/\1/p' "$TMP/reply")
[ -n "$ORDER" ] || die "Unexpected answer from $SITE."

(umask 022 && mkdir -p "$PROOFS")
grep '^FILE ' "$TMP/reply" >"$TMP/files" || die "Unexpected answer from $SITE."
while read -r _ token contents; do
  case $token in '' | *[!A-Za-z0-9_-]*) die "Unexpected answer from $SITE." ;; esac
  printf '%s' "$contents" >"$PROOFS/$token"
  chmod 644 "$PROOFS/$token"
  PLACED="$PLACED $token"
done <"$TMP/files"

tries=1
until api POST "orders/$ORDER/check"; do
  [ $tries -lt 3 ] || die "$(cat "$TMP/reply")"
  tries=$((tries + 1))
  sleep 10
done

api POST "orders/$ORDER/issue" || die "$(cat "$TMP/reply")"
cp "$TMP/reply" "$TMP/cert.pem"
[ "$(openssl x509 -noout -pubkey -in "$TMP/cert.pem" 2>/dev/null)" = "$(openssl rsa -pubout -in "$TMP/key.pem" 2>/dev/null)" ] ||
  die "The certificate doesn't match the private key. Nothing was changed."

# Copy next to the old files first, so the swap itself can't fail halfway.
cp "$TMP/key.pem" "$KEY.new"
cp "$TMP/cert.pem" "$CERT.new"
chmod 644 "$CERT.new"
: >"$PENDING"
mv "$KEY.new" "$KEY"
mv "$CERT.new" "$CERT"
echo "$WANT" >"$LIST"
say "Saved in $CERT_DIR. $(openssl x509 -noout -enddate -in "$CERT" | sed 's/notAfter=/Valid until /')"
reload
