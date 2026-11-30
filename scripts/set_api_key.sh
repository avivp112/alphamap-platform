#!/usr/bin/env bash
# scripts/set_api_key.sh — paste a new API key without it being shown, check it against its provider BEFORE it is saved to ~/.finance_keys.
#   bash scripts/set_api_key.sh SERP_KEY          (also ANTHROPIC_API_KEY, JINA_API_KEY, TAVILY_API_KEY)
# The key is read silently (never on screen, never in the shell history), cleaned of spaces / quotes / line breaks, and — for Serper, Anthropic, Jina, Tavily — accepted by the provider. Only then is the file changed:
# a dated backup, only that variable's line replaced (or added), the file readable by you alone. KEYS_FILE=… changes the file; SKIP_CHECK=1 skips the provider call (tests).
set -u
NAME="${1:-}"; FILE="${KEYS_FILE:-$HOME/.finance_keys}"
case "$NAME" in SERP_KEY|ANTHROPIC_API_KEY|JINA_API_KEY|TAVILY_API_KEY) ;; *) echo "usage: bash scripts/set_api_key.sh SERP_KEY | ANTHROPIC_API_KEY | JINA_API_KEY | TAVILY_API_KEY"; exit 2 ;; esac
printf 'Paste the new %s (nothing will be shown), then press Enter: ' "$NAME"
IFS= read -rs KEY; echo
KEY="${KEY//[[:space:]\"\']/}"
if [ "${#KEY}" -lt 20 ]; then echo "The key is too short (${#KEY} characters): it was probably cut when pasting. Nothing was changed."; exit 1; fi
if [ -z "${SKIP_CHECK:-}" ]; then
  case "$NAME" in
    SERP_KEY)           out="$(curl -s -m 25 -X POST https://google.serper.dev/search -H "X-API-KEY: $KEY" -H "Content-Type: application/json" -d '{"q":"test","num":1}')"; ok='"organic"' ;;
    ANTHROPIC_API_KEY)  out="$(curl -s -m 25 "https://api.anthropic.com/v1/models?limit=1" -H "x-api-key: $KEY" -H "anthropic-version: 2023-06-01")"; ok='"data"' ;;
    JINA_API_KEY)       out="$(curl -s -m 25 "https://r.jina.ai/https://example.com" -H "Authorization: Bearer $KEY" -H "Accept: text/plain")"; ok='Example Domain' ;;
    TAVILY_API_KEY)     out="$(curl -s -m 25 -X POST https://api.tavily.com/search -H "Content-Type: application/json" -d "{\"api_key\":\"$KEY\",\"query\":\"test\",\"max_results\":1}")"; ok='"results"' ;;
  esac
  case "$out" in *"$ok"*) echo "$NAME is accepted by its provider." ;; *) echo "The provider did not accept it: $(printf '%s' "$out" | head -c 160)"; echo "Nothing was changed."; exit 1 ;; esac
fi
[ -f "$FILE" ] || : > "$FILE"
BAK="$FILE.bak.$(date +%Y%m%d%H%M%S)"; cp -p "$FILE" "$BAK" && chmod 600 "$BAK"
TMP="$(mktemp)"
NEWKEY="$KEY" VAR="$NAME" awk '$0 ~ "^[[:space:]]*(export[[:space:]]+)?" ENVIRON["VAR"] "=" { if (!done) { print "export " ENVIRON["VAR"] "=\"" ENVIRON["NEWKEY"] "\""; done = 1 }; next } { print } END { if (!done) print "export " ENVIRON["VAR"] "=\"" ENVIRON["NEWKEY"] "\"" }' "$FILE" > "$TMP" && cat "$TMP" > "$FILE"
rm -f "$TMP"; chmod 600 "$FILE"; unset KEY
echo "Saved in $FILE (the old file is kept as $BAK). Now run:  source ~/start.sh"
