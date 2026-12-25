#!/bin/bash
cd "$(dirname "$0")"
echo "Party of AI → http://localhost:8080"
echo "Leave this window open. Press Control-C to stop."
python3 -m http.server 8080
