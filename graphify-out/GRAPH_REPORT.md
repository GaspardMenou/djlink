# Graph Report - DJlink  (2026-12-12)

## Corpus Check
- 34 files · ~105,865 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 2, .command 1, .icns 1)

## Summary
- 467 nodes · 921 edges · 24 communities (12 shown, 12 thin omitted)
- Extraction: 89% EXTRACTED · 11% INFERRED · 0% AMBIGUOUS · INFERRED: 102 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d4310dbd`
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
- motion-check.js
- ReplayExport.java
- RecordedSession
- LinuxLauncher.java
- WavePalette
- build-linux.sh
- DJLink.png · icône source
- wave-renderer.js
- browser-check.js
- simulation-check.js
- DjSimulation

## God Nodes (most connected - your core abstractions)
1. `DjLink` - 68 edges
2. `RegressionCheck` - 24 edges
3. `Exchange` - 23 edges
4. `AppDelegate` - 15 edges
5. `ReplayExport` - 14 edges
6. `DeckStatusSelection` - 13 edges
7. `CdjStatus` - 12 edges
8. `render()` - 12 edges
9. `DJ Link` - 12 edges
10. `NetworkStats` - 11 edges

## Surprising Connections (you probably didn't know these)
- `ClockSchedule` --references--> `OutputSource`  [EXTRACTED]
  src/main/java/local/djlink/ClockSchedule.java → src/main/java/local/djlink/DjLink.java
- `DjLink` --references--> `CdjStatus`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java
- `DjLink` --references--> `Receiver`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/test/java/local/djlink/RegressionCheck.java
- `DjLink` --references--> `DeckStatusSelection`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/DeckStatusSelection.java
- `DjLink` --references--> `Beat`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java

## Import Cycles
- None detected.

## Communities (24 total, 12 thin omitted)

### Community 0 - "DjLink"
Cohesion: 0.07
Nodes (10): DeckStatusSelection, CachedWave, DjLink, LoopWindow, NetworkStats, OutputSource, Settings, WaveRetry (+2 more)

### Community 1 - "assemble-windows-beta4-test.py"
Cohesion: 0.11
Nodes (7): build(), fetch(), check_jar(), check_zip_member(), main(), sha256(), verify_base()

### Community 2 - "wave-check.js"
Cohesion: 0.19
Nodes (9): assert, cacheChecks(), deck, deferred(), fs, renderChecks(), response(), vm (+1 more)

### Community 4 - "AppDelegate"
Cohesion: 0.09
Nodes (3): AppKit, AppDelegate, WebKit

### Community 6 - "RegressionCheck"
Cohesion: 0.10
Nodes (9): ClockSchedule, CdjStatus, RegressionCheck, CdjStatus, Beat, Receiver, Receiver, CdjStatus (+1 more)

### Community 7 - "DeckMotion"
Cohesion: 0.20
Nodes (5): Panneau Régie lumière, Interface web · régie live quatre decks, Panneau Diagnostic PRO DJ LINK, DeckMotion, WaveCache

### Community 8 - "app.js"
Cohesion: 0.14
Nodes (25): animateWaves(), bpm(), colors, esc(), formatTime(), hint(), loadWave(), loopLabel() (+17 more)

### Community 9 - "DJ Link"
Cohesion: 0.05
Nodes (35): Assemblage de préparation sur Mac, Build Windows natif, Préparer la bêta 4 Windows, Affectation, fraîcheur et présentation, Analyse passive pendant le mix du 27 novembre, Capture Ethernet directe sur le Mac, Données du mixeur XDJ-AZ dans DJLink, Essais sur matériel nécessaires (+27 more)

### Community 11 - "motion-check.js"
Cohesion: 0.18
Nodes (8): Windows app · GitHub Actions, assert, deck, eased, frozen, jitter, m, Motion

### Community 12 - "ReplayExport.java"
Cohesion: 0.08
Nodes (5): Frame, Packet, PacketKey, Recording, ReplayExport

### Community 21 - "browser-check.js"
Cohesion: 0.18
Nodes (6): dir, fs, os, path, {pathToFileURL}, {spawnSync}

### Community 22 - "simulation-check.js"
Cohesion: 0.20
Nodes (8): check.sh script, assert, DjSimulation, frames, initial, RecordedSession, replay, simulation

## Knowledge Gaps
- **9 isolated node(s):** `PATH`, `AppKit`, `WebKit`, `DJLink.png · icône source`, `DJLink.icns et DJLink.ico` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 174 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **12 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Windows app · GitHub Actions` connect `motion-check.js` to `app.js`, `DjLink`, `wave-check.js`?**
  _High betweenness centrality (0.334) - this node is a cross-community bridge._
- **What connects `PATH`, `AppKit`, `WebKit` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `DjLink` be split into smaller, more focused modules?**
  _Cohesion score 0.06518987341772152 - nodes in this community are weakly interconnected._
- **Why does `DjLink` connect `DjLink` to `DjLink.java`, `ReplayExport.java`, `RegressionCheck`?**
  _High betweenness centrality (0.193) - this node is a cross-community bridge._
- **Should `assemble-windows-beta4-test.py` be split into smaller, more focused modules?**
  _Cohesion score 0.11092436974789915 - nodes in this community are weakly interconnected._
- **Why does `check.sh script` connect `simulation-check.js` to `assemble-windows-beta4-test.py`, `wave-check.js`, `motion-check.js`?**
  _High betweenness centrality (0.150) - this node is a cross-community bridge._
- **Should `DjLink.java` be split into smaller, more focused modules?**
  _Cohesion score 0.09090909090909091 - nodes in this community are weakly interconnected._