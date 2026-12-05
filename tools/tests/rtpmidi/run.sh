#!/bin/sh
# Tests the network MIDI class against a pretend computer. Needs a JDK and python3.
set -e
cd "$(dirname "$0")"
OUT=$(mktemp -d)
javac -d "$OUT" ../../../app/src/main/java/io/github/alonmeller/chorday/RtpMidi.java Harness.java
java -cp "$OUT" Harness > "$OUT/java.log" 2>&1 &
sleep 1.5
python3 peer.py
sleep 5
grep -q "BEAT 2 1[12][0-9]" "$OUT/java.log" && echo "clock followed" || { cat "$OUT/java.log"; exit 1; }
