#!/bin/sh
set -eu
cd "$(dirname "$0")"
python3 build.py
python3 src/test/mesure-reception-check.py
python3 -B src/test/protocol-check.py
mkdir -p target/checks
javac --release 17 -encoding UTF-8 -cp target/djlink-1.1.0.jar -d target/checks src/test/java/local/djlink/*.java
java -ea -cp target/checks:target/djlink-1.1.0.jar local.djlink.SelfCheck
if command -v node >/dev/null 2>&1; then
  for script in src/main/resources/web/*.js; do node --check "$script"; done
  node src/test/motion-check.js
  node src/test/wave-check.js
  node src/test/simulation-check.js
  node src/test/rhythm-check.js
  node src/test/timecode-check.js
  node src/test/local-player-check.js
fi
