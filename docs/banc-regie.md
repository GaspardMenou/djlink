# Lot 6 · Fiche de banc hors spectacle

Une fiche par configuration, phase et trajet. Motiver chaque essai omis. Conserver journaux et captures brutes en local, sans secrets dans le rapport.

| À renseigner avant l’essai | Relevé |
| --- | --- |
| Identifiant, date, horaires, opérateur, responsable de la reprise manuelle | … |
| Phase (à froid / répétition encadrée), topologie, plan du réseau filaire isolé, charge prévue | … |
| Lecteurs, mixeur, machine, interfaces, Pi, récepteur et console ou onPC (modèles, firmwares, pilotes) | … |
| Par hôte, CPU, RAM, OS, architecture, JDK, version DJ Link, commit et modifications, navigateur, Carabiner, version MA2 | … |
| Média autorisé, support, grille, BPM, source et session → voie → référence lumière → port et récepteur | … |
| Seuils convenus avant mesure (écart, gigue, dérive, pertes, délai d’arrêt et reprise), durée et répétitions | … |

## 1. À froid · vérifier les protections avant tout envoi

- [ ] Banc séparé des réseaux artistes, lumière et public. Un seul moteur. Aucune commande artiste ni retour MIDI vers les machines. Xone en USB MIDI, [jamais de X:LINK sur Ethernet, PC ou Pi](https://support.allen-heath.com/hc/en-gb/articles/24249679937297-Xone-96-X-link-with-K-series).
- [ ] Copie du show, cue factice, DMX débranché, diffusion et retours audio isolés. Tester la commande manuelle. Le lecteur local peut produire du son même en simulation.
- [ ] Au démarrage, MIDI et OSC coupés, séquences désarmées. Utiliser la démo autonome hors ligne. **Simulateur** ne coupe pas les sorties live. Confirmer localement chaque destination de test avant activation. Une seule clock par destination.

### Configurations à distinguer

Reprendre les [gestes de recette](recette-regie.md). Pour chaque source, relever modèle, Player No., identité, session, voie réelle, titre, wave, master, transport et position (précise, estimée ou absente). Vérifier la détection sur les appareils, au-delà des tuiles affichées.

| Configuration | Contrôle spécifique | Observations / preuve |
| --- | --- | --- |
| A · XDJ-AZ autonome | Quatre decks internes, USB 2, statuts standard et Lighting. Le rejeu A ne valide pas B. | … |
| B · AZ avec lecteurs externes | [PRO DJ LINK Mode actif, Wi-Fi interne coupé](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Settings/Settings.htm). Internes 1/2 et [jusqu’à deux externes filaires](https://downloads.support.alphatheta.com/manuals/all-in-one-dj-systems/XDJ-AZ/html/en/000COV_en/Product_overview/Product_overview.htm). Contrôler la voie de chaque source à l’arrivée et au retrait. Aucun deck interne fantôme 3/4. | … |
| CDJ sans AZ | Trois relevés distincts à 1, 2 et 6 lecteurs. Tester 3000 et 3000X, numéros 5/6, conflits, média local puis partagé. Distinguer lecteur actif et hôte du média. | 1 … / 2 … / 6 … |
| [Hybride](regie-live.md) | CDJ à 150 BPM, machine à 148, Xone puis [Link](ableton-link.md) avec un seul point d’écoute. Clock seule, Start/Stop/Continue, départ du pair, fader ouvert à l’arrêt, zéro et inconnu. Choisir et verrouiller la référence sans modifier le master. Aucune bascule implicite. Vérifier la disparition des prévisions sans phase ou grille fiable. | … |
| [Passerelle Pi](entrees-midi-et-pi.md) | Comparer la liaison directe à StageBridge sur Pi réel, même JAR et Java 17+ ARM64 natif. Vérifier ports et TLS mutuel. MIDI, Xone et Link passent par le Pi, les lecteurs restent en régie. | … |

### Mesurer ce qui arrive

Enregistrer le clic synthétique lu et le signal reçu sur **une même base de temps**. Sans référence commune ou si l’incertitude empêche de trancher, laisser la précision indéterminée.

Point mesuré (entrée, décodage, réponse visible) … · instrument … · fréquence … · repère commun … · décalage étalonné … ms · incertitude ± … ms

| Trajet à isoler | Essai et critère | Relevé |
| --- | --- | --- |
| [Sorties DJ Link](../README.md#lumière) | Comparer envois et réceptions séparément pour MIDI Clock (192 ticks sur 8 temps stables), tap MIDI (note par pulsation, vérifier le Speed Master MA2) et OSC. Référence MIDI ou Link → deck OSC 0, aucun `/djlink/beat`. | … |
| [Séquences du lot 5](sequences.md) | Repère **visuel uniquement**, sans LTC ni MTC. Noter lecteur, morceau, bornes, cadence et décalage. Refuser une position non qualifiée. Vérifier le désarmement sur pause, saut détecté, boucle, fin, changement de titre ou perte, sans réarmement au retour. Tempo et lecteur local indépendants. | … |
| [Entrée grandMA2](compatibilite-timecode-cdj.md) | Générateur **externe**, LTC puis MTC séparément. Qualifie uniquement le trajet générateur → MA2. Une image à 25 i/s (40 ms) reste un objectif provisoire en régime stable. | … |

### Interverrouillage grandMA2

Générateur … · entrée … · slot externe … · cadence … · décalage unique … · cue … · [réglages MA2](https://help2.malighting.com/grandMA2/en/help/key_keyword_timecode.html) · `AutoStart` (commencer sur Off) … · `StatusCall` … · `SwitchOff` …

Après un passage volontaire, tester pause, saut arrière, perte et retour du signal avant la cue. Franchir à nouveau le repère sans réarmer (zéro départ), puis après réarmement explicite (un départ). Relever chaque transition.

| Geste / heure | Slot (signal et temps) | Playbacks, cue et nombre de départs | Commande manuelle / preuve |
| --- | --- | --- | --- |
| … | … | … | … |

**Bloquer la qualification** si le show ou une cue repart sans réarmement volontaire, si la commande manuelle devient indisponible ou si une sortie atteint une destination imprévue. Couper la synchronisation en cause, désarmer et reprendre en manuel.

## 2. Endurance puis répétition encadrée

- [ ] Tenir **1 h en continu** sous charge réaliste, sources simultanées et chargements de waves. Comparer début et fin. Relever CPU, RAM, trafic, aller-retour et gigue du Pi. Isoler les périodes stables des incidents.
- [ ] Sur banc isolé, avec médias locaux indépendants pour les coupures, varier pitch, pause, saut, boucle et master. Tester les coupures USB et réseau, les redémarrages du Pi puis du serveur et les changements de session. Sur données synthétiques, introduire délai, pertes, doublons, réordonnancement et congestion. Vérifier le rejet d’une passerelle inconnue et d’un ancien état.
- [ ] Chronométrer perte → alerte → arrêt effectif → retour. Après 1 s sans état valide du Pi, vérifier le retrait des sources distantes et le maintien des locales. Aucun état périmé, double beat ou rattrapage. Contrôler l’état complet de la nouvelle session avant resélection. Au redémarrage du moteur, sorties coupées et commande manuelle disponible.
- [ ] Après validation des protections à froid, répéter hors spectacle avec l’équipe, sur les seuls trajets retenus et toujours isolés. Refaire transitions et repli. Consigner séparément les écarts avec le banc.

| Heure / incident | Attendu et observé à la réception | Délais, pertes, doublons | Repli testé / preuve locale |
| --- | --- | --- | --- |
| … | … | … | … |

## 3. Trois verdicts indépendants

Joindre les [mesures logicielles](qualification-logicielle.md) et le [dépouillement CSV](mesure-reception.md) par trajet et condition. Indiquer effectif, p50/p95/p99/max en ms, décalage fixe, gigue, dérive sur la durée, manquants et doublons. Ne pas soustraire les temps monotones d’hôtes différents sans correspondance étalonnée. Le demi-aller-retour du Pi reste une estimation.

| Verdict | Preuve requise | Conclusion, limites et référence |
| --- | --- | --- |
| Parité fonctionnelle | Comparer les états sur traces identiques. Relever écarts, `capture_drop` et erreurs disque. Le rejeu à pas de 100 ms sur horloge simulée ne mesure pas la latence. | … |
| Timing logiciel natif | Même hôte cible, mêmes entrées, charge et sorties simulées. Instrumenter réception, décodage, publication et planification. Cible absente ou étapes non instrumentées → non vérifié. | … |
| Précision et perte/reprise côté réception réelle | Mesure commune et incertitude, incidents, état du récepteur et reprise manuelle par trajet. Sans banc, inscrire « non testé physiquement ». | … |

Périmètre retenu … · exclusions et limites connues … · repli validé et responsable … · essais à reprendre … · date et visa …
