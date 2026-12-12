#!/bin/zsh
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
PORT=8000
URL="http://localhost:${PORT}/"
API_BUILD='"build": "mailhelp-multiscreen-20261116"'

PYTHON_BIN=""
for candidate in "$HOME/anaconda3/bin/python3" "$(command -v python3)"; do
  if [[ -x "$candidate" ]] && "$candidate" -c 'import pandas, numpy, matplotlib' >/dev/null 2>&1; then
    PYTHON_BIN="$candidate"
    break
  fi
done

if [[ -z "$PYTHON_BIN" ]]; then
  echo "Mailhelp needs pandas, NumPy, and Matplotlib. In Terminal, run:"
  echo "python3 -m pip install -r \"$APP_DIR/requirements.txt\""
  read "?Press Return to close this window."
  exit 1
fi

API_PORT=""
API_URL=""
API_READY=0
for candidate in {8005..8009}; do
  CANDIDATE_API_URL="http://127.0.0.1:${candidate}/api/health"
  if curl -fsS "$CANDIDATE_API_URL" 2>/dev/null | grep -Fq "$API_BUILD"; then
    API_PORT="$candidate"
    API_URL="$CANDIDATE_API_URL"
    API_READY=1
    break
  fi
  HTTP_STATUS="$(curl -sS --max-time 1 -o /dev/null -w '%{http_code}' "$CANDIDATE_API_URL" 2>/dev/null)"
  if [[ "$HTTP_STATUS" == "000" || -z "$HTTP_STATUS" ]]; then
    API_PORT="$candidate"
    API_URL="$CANDIDATE_API_URL"
    API_LOG="/tmp/mailhelp-local-api-${API_PORT}.log"
    nohup "$PYTHON_BIN" "$APP_DIR/mailhelp_api.py" --host 127.0.0.1 --port "$API_PORT" >"$API_LOG" 2>&1 &
    echo $! >"/tmp/mailhelp-local-api-${API_PORT}.pid"
    for attempt in {1..50}; do
      if curl -fsS "$API_URL" 2>/dev/null | grep -Fq "$API_BUILD"; then API_READY=1; break; fi
      sleep 0.2
    done
    if [[ "$API_READY" -eq 1 ]]; then break; fi
    echo "Mailhelp's Python service did not start on port $API_PORT. See $API_LOG."
    read "?Press Return to close this window."
    exit 1
  fi
done
if [[ "$API_READY" -ne 1 ]]; then
  echo "No current Mailhelp Python service or free API port was found between 8005 and 8009."
  read "?Press Return to close this window."
  exit 1
fi

site_is_current() {
  curl -fsS "$1" 2>/dev/null | grep -Fq 'id="page-review-queue"'
}

if site_is_current "$URL"; then
  open "$URL"
  exit 0
fi

if curl -fsS -o /dev/null "$URL" 2>/dev/null; then
  echo "Port 8000 is serving an older or different website. Keeping it untouched and looking for a free Mailhelp port..."
  SITE_READY=0
  for candidate in {8010..8020}; do
    CANDIDATE_URL="http://localhost:${candidate}/"
    if site_is_current "$CANDIDATE_URL"; then
      PORT="$candidate"
      URL="$CANDIDATE_URL"
      SITE_READY=1
      break
    fi
    if ! curl -fsS -o /dev/null "$CANDIDATE_URL" 2>/dev/null; then
      PORT="$candidate"
      URL="$CANDIDATE_URL"
      break
    fi
  done
  if [[ "$PORT" -eq 8000 ]]; then
    echo "No free Mailhelp web port was found between 8010 and 8020."
    read "?Press Return to close this window."
    exit 1
  fi
else
  SITE_READY=0
fi

if [[ "$SITE_READY" -ne 1 ]]; then
  LOG_FILE="/tmp/mailhelp-local-server-${PORT}.log"
  nohup "$PYTHON_BIN" -m http.server "$PORT" --bind 127.0.0.1 --directory "$APP_DIR" >"$LOG_FILE" 2>&1 &
  echo $! >"/tmp/mailhelp-local-server-${PORT}.pid"
  for attempt in {1..40}; do
    if site_is_current "$URL"; then SITE_READY=1; break; fi
    sleep 0.2
  done
fi

if [[ "$SITE_READY" -ne 1 ]]; then
  echo "Mailhelp could not serve the updated website at $URL. Check the server log in /tmp."
  read "?Press Return to close this window."
  exit 1
fi

echo "Updated Mailhelp is running at $URL"
open "$URL"
