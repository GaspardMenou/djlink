# Graph Report - DJlink  (2026-12-12)

## Corpus Check
- 34 files · ~105,973 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 2, .command 1, .icns 1)

## Summary
- 468 nodes · 922 edges · 21 communities (11 shown, 10 thin omitted)
- Extraction: 89% EXTRACTED · 11% INFERRED · 0% AMBIGUOUS · INFERRED: 102 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `f63283c6`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- DjLink
- assemble-windows-beta4-test.py
- wave-check.js
- DjLink.java
- AppDelegate
- Exchange
- RegressionCheck
- DeckMotion
- app.js
- DJ Link
- Equalizer motif: four cyan bars on a dark rounded square
- .main
- ReplayExport.java
- simulation-check.js
- LinuxLauncher.java
- WavePalette
- build-linux.sh
- DJLink.png · icône source
- wave-renderer.js

## God Nodes (most connected - your core abstractions)
1. `DjLink` - 68 edges
2. `RegressionCheck` - 24 edges
3. `Exchange` - 23 edges
4. `AppDelegate` - 15 edges
5. `ReplayExport` - 14 edges
6. `DeckStatusSelection` - 13 edges
7. `DJ Link` - 13 edges
8. `CdjStatus` - 12 edges
9. `render()` - 12 edges
10. `NetworkStats` - 11 edges

## Surprising Connections (you probably didn't know these)
- `DjLink` --references--> `DeckStatusSelection`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/DeckStatusSelection.java
- `DjLink` --references--> `CdjStatus`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java
- `DjLink` --references--> `Receiver`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/test/java/local/djlink/RegressionCheck.java
- `ClockSchedule` --references--> `OutputSource`  [EXTRACTED]
  src/main/java/local/djlink/ClockSchedule.java → src/main/java/local/djlink/DjLink.java
- `DjLink` --references--> `Beat`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java

## Import Cycles
- None detected.

## Communities (21 total, 10 thin omitted)

### Community 0 - "DjLink"
Cohesion: 0.09
Nodes (7): ClockSchedule, CachedWave, DjLink, OutputSource, Settings, WaveRetry, Beat

### Community 1 - "assemble-windows-beta4-test.py"
Cohesion: 0.11
Nodes (7): build(), fetch(), check_jar(), check_zip_member(), main(), sha256(), verify_base()

### Community 2 - "wave-check.js"
Cohesion: 0.06
Nodes (24): Windows app · GitHub Actions, check.sh script, dir, fs, os, path, {pathToFileURL}, {spawnSync} (+16 more)

### Community 4 - "AppDelegate"
Cohesion: 0.09
Nodes (3): AppKit, AppDelegate, WebKit

### Community 6 - "RegressionCheck"
Cohesion: 0.12
Nodes (8): CdjStatus, RegressionCheck, CdjStatus, Beat, Receiver, Receiver, CdjStatus, TestMidiReceiver

### Community 7 - "DeckMotion"
Cohesion: 0.20
Nodes (5): Panneau Régie lumière, Interface web · régie live quatre decks, Panneau Diagnostic PRO DJ LINK, DeckMotion, WaveCache

### Community 8 - "app.js"
Cohesion: 0.14
Nodes (25): animateWaves(), bpm(), colors, esc(), formatTime(), hint(), loadWave(), loopLabel() (+17 more)

### Community 9 - "DJ Link"
Cohesion: 0.05
Nodes (36): Assemblage de préparation sur Mac, Build Windows natif, Préparer la bêta 4 Windows, Affectation, fraîcheur et présentation, Analyse passive pendant le mix du 27 novembre, Capture Ethernet directe sur le Mac, Données du mixeur XDJ-AZ dans DJLink, Essais sur matériel nécessaires (+28 more)

### Community 11 - ".main"
Cohesion: 0.11
Nodes (4): DeckStatusSelection, LoopWindow, NetworkStats, SelfCheck

### Community 12 - "ReplayExport.java"
Cohesion: 0.10
Nodes (5): Frame, Packet, PacketKey, Recording, ReplayExport

### Community 13 - "simulation-check.js"
Cohesion: 0.10
Nodes (10): RecordedSession, SessionPlayer, DjSimulation, assert, DjSimulation, frames, initial, RecordedSession (+2 more)

## Knowledge Gaps
- **9 isolated node(s):** `PATH`, `AppKit`, `WebKit`, `Panneau Régie lumière`, `Equalizer motif: four cyan bars on a dark rounded square` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 175 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **10 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Windows app · GitHub Actions` connect `wave-check.js` to `app.js`, `.main`?**
  _High betweenness centrality (0.333) - this node is a cross-community bridge._
- **What connects `PATH`, `AppKit`, `WebKit` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `DjLink` be split into smaller, more focused modules?**
  _Cohesion score 0.08925979680696662 - nodes in this community are weakly interconnected._
- **Why does `DjLink` connect `DjLink` to `.main`, `DjLink.java`, `ReplayExport.java`, `RegressionCheck`?**
  _High betweenness centrality (0.192) - this node is a cross-community bridge._
- **Should `assemble-windows-beta4-test.py` be split into smaller, more focused modules?**
  _Cohesion score 0.11092436974789915 - nodes in this community are weakly interconnected._
- **Why does `check.sh script` connect `wave-check.js` to `assemble-windows-beta4-test.py`, `simulation-check.js`?**
  _High betweenness centrality (0.149) - this node is a cross-community bridge._
- **Should `wave-check.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06156156156156156 - nodes in this community are weakly interconnected._