#!/usr/bin/env bash
# scripts/set_anthropic_key.sh — paste a new ANTHROPIC_API_KEY into the terminal without it being shown, checked against Anthropic BEFORE it is saved to ~/keys.sh.
#   bash scripts/set_anthropic_key.sh
# The key is read silently (it never appears on screen or in the shell history), cleaned of spaces, quotes and line breaks, must look like an Anthropic key, and must be accepted by the
# API. Only then is ~/.finance_keys changed: a dated backup is kept next to it, only the ANTHROPIC_API_KEY line is replaced (or added), and the file is made readable by you alone.
# KEYS_FILE=... changes the file; SKIP_CHECK=1 skips the call to the API (for tests).
set -u
FILE="${KEYS_FILE:-$HOME/.finance_keys}"

printf 'Paste the new Anthropic API key (nothing will be shown), then press Enter: '
IFS= read -rs KEY
echo
KEY="${KEY//[[:space:]\"\']/}"

case "$KEY" in
  sk-ant-*) ;;
  *) echo "That does not look like an Anthropic key (it starts with sk-ant-). Nothing was changed."; exit 1 ;;
esac
if [ "${#KEY}" -lt 80 ]; then echo "The key is too short (${#KEY} characters): it was probably cut when pasting. Nothing was changed."; exit 1; fi

if [ -z "${SKIP_CHECK:-}" ]; then
  out="$(curl -s -m 25 "https://api.anthropic.com/v1/models?limit=1" -H "x-api-key: $KEY" -H "anthropic-version: 2023-06-01")"
  case "$out" in
    '{"data"'*) echo "Anthropic accepts the key." ;;
    *) echo "Anthropic did not accept it: $(printf '%s' "$out" | head -c 200)"; echo "Nothing was changed."; exit 1 ;;
  esac
fi

[ -f "$FILE" ] || : > "$FILE"
BAK="$FILE.bak.$(date +%Y%m%d%H%M%S)"
cp -p "$FILE" "$BAK" && chmod 600 "$BAK"
TMP="$(mktemp)"
NEWKEY="$KEY" awk '
  /^[[:space:]]*(export[[:space:]]+)?ANTHROPIC_API_KEY=/ { if (!done) { print "export ANTHROPIC_API_KEY=\"" ENVIRON["NEWKEY"] "\""; done = 1 } ; next }
  { print }
  END { if (!done) print "export ANTHROPIC_API_KEY=\"" ENVIRON["NEWKEY"] "\"" }
' "$FILE" > "$TMP" && cat "$TMP" > "$FILE"
rm -f "$TMP"
chmod 600 "$FILE"
unset KEY
echo "Saved in $FILE (the old file is kept as $BAK). Now run:  source ~/start.sh"
