#!/bin/bash
# Starts and stops the Sound Garden server for the Mac app. build.sh puts a copy of this inside the app,
# with the two lines below filled in.
#   garden.sh start   make sure the server is up, then print the big screen's address
#   garden.sh stop    stop it
PROJECT="@PROJECT@"
PORT="@PORT@"
LOG="$HOME/Library/Logs/Sound Garden.log"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"      # an app opened from the Dock doesn't get the Terminal's
fail() { echo "$1" >&2; exit 1; }

holder() { lsof -nP -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null | head -1; }      # whoever has the port
ours() {                                                                   # is that a garden? (asked by what it answers, so it holds if the folder has moved)
  [[ -n "$1" && "$(ps -o command= -p "$1")" == *server.js* && "$(curl -s -m 2 "http://127.0.0.1:$PORT/info")" == *'"join"'* ]]
}

case "$1" in
start)
  cd "$PROJECT" 2>/dev/null || fail "The sound-garden folder isn't at $PROJECT any more. If it moved, run tools/mac-app/build.sh from its new place."
  pid=$(holder)
  if [ -n "$pid" ]; then
    ours "$pid" || fail "Something else is using port $PORT ($(ps -o comm= -p "$pid" | xargs basename)). Quit it, then try again."
  else
    command -v node >/dev/null || fail "Node isn't installed, and the garden's server needs it. Get it from nodejs.org."
    [ -d node_modules/ws ] || npm install --omit=dev >"$LOG" 2>&1 || fail "Couldn't install what the server needs. The internet may be off. Details: $LOG"
    PORT="$PORT" nohup node server.js >"$LOG" 2>&1 </dev/null &
    pid=$!
    for _ in $(seq 100); do                                # up to 10 s
      [ "$(holder)" = "$pid" ] && break
      kill -0 "$pid" 2>/dev/null || fail "The server stopped as it was starting: $(grep -m1 -E '^[A-Za-z]*Error' "$LOG" || tail -1 "$LOG")"
      sleep 0.1
    done
    [ "$(holder)" = "$pid" ] || { kill "$pid"; fail "The server didn't start in time. Details: $LOG"; }
  fi
  echo "http://localhost:$PORT/"
  ;;
stop)
  pid=$(holder)
  if ours "$pid"; then kill "$pid"; fi
  ;;
esac
