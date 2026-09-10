#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

# Start backend API
cd "$ROOT/backend"
node src/index.js &
BACKEND_PID=$!

# Start frontend (exposed preview port)
cd "$ROOT/frontend"
npm run dev

trap "kill $BACKEND_PID" EXIT
