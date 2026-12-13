# Graph Report - DJlink  (2026-12-13)

## Corpus Check
- 40 files · ~116,686 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 2, .command 1, .icns 1)

## Summary
- 498 nodes · 960 edges · 23 communities (14 shown, 9 thin omitted)
- Extraction: 89% EXTRACTED · 11% INFERRED · 0% AMBIGUOUS · INFERRED: 102 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `29d74124`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- DjLink
- assemble-windows-beta4-test.py
- wave-check.js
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
- ReplayExport
- WavePalette
- build-linux.sh
- Données du mixeur XDJ-AZ dans DJLink
- DJLink.png · icône source
- wave-renderer.js
- Décision du 23 novembre 2026
- pull_request_template.md

## God Nodes (most connected - your core abstractions)
1. `DjLink` - 68 edges
2. `RegressionCheck` - 24 edges
3. `Exchange` - 23 edges
4. `AppDelegate` - 15 edges
5. `ReplayExport` - 14 edges
6. `DJ Link` - 14 edges
7. `DeckStatusSelection` - 13 edges
8. `CdjStatus` - 12 edges
9. `render()` - 12 edges
10. `NetworkStats` - 11 edges

## Surprising Connections (you probably didn't know these)
- `DjLink` --references--> `DeckStatusSelection`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/DeckStatusSelection.java
- `DjLink` --references--> `Beat`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java
- `DjLink` --references--> `CdjStatus`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/main/java/local/djlink/ReplayExport.java
- `DjLink` --references--> `Receiver`  [EXTRACTED]
  src/main/java/local/djlink/DjLink.java → src/test/java/local/djlink/RegressionCheck.java
- `ClockSchedule` --references--> `OutputSource`  [EXTRACTED]
  src/main/java/local/djlink/ClockSchedule.java → src/main/java/local/djlink/DjLink.java

## Import Cycles
- None detected.

## Communities (23 total, 9 thin omitted)

### Community 0 - "DjLink"
Cohesion: 0.09
Nodes (6): ClockSchedule, CachedWave, DjLink, OutputSource, Settings, WaveRetry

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
Cohesion: 0.10
Nodes (9): Beat, CdjStatus, RegressionCheck, CdjStatus, Beat, Receiver, Receiver, CdjStatus (+1 more)

### Community 7 - "DeckMotion"
Cohesion: 0.20
Nodes (5): Panneau Régie lumière, Interface web · régie live quatre decks, Panneau Diagnostic PRO DJ LINK, DeckMotion, WaveCache

### Community 8 - "app.js"
Cohesion: 0.14
Nodes (25): animateWaves(), bpm(), colors, esc(), formatTime(), hint(), loadWave(), loopLabel() (+17 more)

### Community 9 - "DJ Link"
Cohesion: 0.05
Nodes (38): Code de conduite de DJ Link, Modération, Signaler un incident, Travailler ensemble, Contribuer à DJ Link, Développer en local, Proposer une pull request, Reproduire un cas (+30 more)

### Community 11 - ".main"
Cohesion: 0.11
Nodes (4): DeckStatusSelection, LoopWindow, NetworkStats, SelfCheck

### Community 13 - "simulation-check.js"
Cohesion: 0.10
Nodes (10): RecordedSession, SessionPlayer, DjSimulation, assert, DjSimulation, frames, initial, RecordedSession (+2 more)

### Community 14 - "ReplayExport"
Cohesion: 0.30
Nodes (5): Frame, Packet, PacketKey, Recording, ReplayExport

### Community 17 - "Données du mixeur XDJ-AZ dans DJLink"
Cohesion: 0.20
Nodes (10): Affectation, fraîcheur et présentation, Analyse passive pendant le mix du 27 novembre, Capture Ethernet directe sur le Mac, Données du mixeur XDJ-AZ dans DJLink, Essais sur matériel nécessaires, Observation sur XDJ-AZ du 27 novembre 2026, Point de mesure et échelle audio, Réseau et application existante (+2 more)

### Community 21 - "Décision du 23 novembre 2026"
Cohesion: 0.22
Nodes (9): Autres dépendances, Bibliothèques et correctifs, Bêta 4 du 12 décembre 2026, CI Windows et distribution, Compatibilité XDJ-AZ, Décision du 23 novembre 2026, Essai isolé de la préversion, Licences des composants distribués (+1 more)

### Community 22 - "pull_request_template.md"
Cohesion: 0.50
Nodes (3): Modification, Points à relire, Vérifications

## Knowledge Gaps
- **9 isolated node(s):** `PATH`, `AppKit`, `WebKit`, `DJLink.png · icône source`, `DJLink.icns et DJLink.ico` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 194 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Windows app · GitHub Actions` connect `wave-check.js` to `app.js`, `.main`?**
  _High betweenness centrality (0.294) - this node is a cross-community bridge._
- **What connects `PATH`, `AppKit`, `WebKit` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `DjLink` be split into smaller, more focused modules?**
  _Cohesion score 0.0935374149659864 - nodes in this community are weakly interconnected._
- **Why does `DjLink` connect `DjLink` to `.main`, `DjLink.java`, `RegressionCheck`, `ReplayExport`?**
  _High betweenness centrality (0.169) - this node is a cross-community bridge._
- **Should `assemble-windows-beta4-test.py` be split into smaller, more focused modules?**
  _Cohesion score 0.11092436974789915 - nodes in this community are weakly interconnected._
- **Why does `check.sh script` connect `wave-check.js` to `assemble-windows-beta4-test.py`, `simulation-check.js`?**
  _High betweenness centrality (0.131) - this node is a cross-community bridge._
- **Should `wave-check.js` be split into smaller, more focused modules?**
  _Cohesion score 0.06156156156156156 - nodes in this community are weakly interconnected._