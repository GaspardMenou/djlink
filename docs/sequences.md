# Séquences · segment CDJ et lecteur local

Ouvre **Séquences** sur [le poste de régie](http://localhost:8080). Le bouton reste réservé au navigateur local et au simulateur autonome. Les deux commandes d’armement sont indépendantes et ne sont pas mémorisées au rechargement. Le timecode est un repère visuel. Le lecteur local peut réellement produire du son sur le PC, y compris en simulation.

## Essai sans platine

Exécute `python3 scripts/build-demo.py --sequences`, puis ouvre `target/DJ-Link-Sequences.html`. Ce fichier fonctionne sans serveur et sans connexion.

1. Choisis le morceau du CDJ 1. Clique sur **Préparer 10 s à partir d’ici**, puis **Armer le segment**. La position courante et les dix secondes suivantes servent de bornes.
2. Ferme le panneau, ouvre **Régie**, puis choisis le CDJ 2 comme référence lumière. Vérifie que le timecode suit toujours le CDJ 1. **Désarmer** coupe uniquement ce repère.
3. Dans **Séquences**, prépare un autre segment. Essaie **Pause** puis **Reprendre**, **Saut +5 s** ou **Couper les positions** puis **Rétablir les positions**. Chaque interruption exige un nouvel armement. La perte des positions laisse les tempos visibles.
4. Pour tester une boucle, passe au simulateur quatre decks. Place la simulation avant 1 min 05 s, reprends la lecture et arme le deck 3 sur un segment couvrant 144 s du morceau. La boucle du deck désarme le repère.

La simulation hybride recommence après 40 s. Ce retour au début désarme tout segment encore actif. Les exports ReplayExport v1 ne fournissent pas la preuve de continuité requise pour l’armement.

## Préparer un repère sur un morceau

Choisis le lecteur et le morceau chargé. Renseigne **Entrée** et **Sortie** en secondes depuis le début du morceau, au besoin avec trois décimales. Le lecteur doit être en lecture normale avec une position précise et récente. Tu peux armer avant l’entrée ou pendant le segment. L’affichage reste **N/D** jusqu’à l’entrée observée. La borne de sortie est exclue.

Les cadences entières proposées sont 24, 25 et 30 images/s. Le décalage signé s’applique à la position du morceau. Pour faire démarrer le compteur à zéro à 60 secondes, choisis 25 images/s et un décalage de −1 500 images. Pour ajouter une heure au même rythme, utilise +90 000 images. Les réglages sortant de la plage de 0 à 24 heures sont refusés.

Pendant le segment, **HH:MM:SS:FF** représente les heures, minutes, secondes et images. L’heure locale est affichée séparément, de même que les durées écoulée et restante. Fermer le panneau garde le repère visible sur le bouton et dans la vue Régie. Une pause, une boucle, un saut détecté, le mode Slip, la marche arrière, une fin, un changement de morceau ou de session, une perte de signal ou le passage de la page en arrière-plan désarment le segment. Revenir au premier plan ou reconnecter une source ne le relance pas.

### Limites du suivi

- L’armement reste lié à cette page, au lecteur, à sa génération, au lecteur source, au support, au type et à l’identifiant du morceau. Le master DJ et la référence lumière restent indépendants.
- Le moteur distingue les paquets de position absolue des estimations issues de la grille. Le [guide Beat Link Trigger](https://blt-guide.deepsymmetry.org/beat-link-trigger/next/Players.html) précise ce que le CDJ-3000 transmet. Si le couple matériel et firmware ne fournit pas de position qualifiée, le monitoring reste disponible et le timecode reste désarmé.
- Dans les états en direct, `positionAgeMs` mesure l’âge de la position absolue et `positionSampleMs` son instant de réception sur l’horloge monotone du moteur. `transportRevision` change à chaque discontinuité détectée, même si deux changements surviennent entre deux lectures du navigateur. Les valeurs d’horloges différentes ne sont pas comparées directement.
- L’affichage interpole la position à partir de la vitesse de lecture. Il refuse un âge cumulé de 500 ms ou plus, délai de réponse compris. Le moteur détecte les écarts de position supérieurs à 50 ms en lecture, tout recul rapporté en marche avant et une position brute figée pendant au moins 500 ms. Un support ou un type de piste inconnu empêche aussi l’armement. Des déplacements très courts peuvent rester indiscernables. Ces seuils ne garantissent aucune précision physique à l’image près.

## Lire un fichier sur le PC

Vérifie la sortie audio et le niveau du PC avant l’essai. Clique sur **Ouvrir un audio** et sélectionne un fichier local autorisé, par exemple un WAV ou MP3 pris en charge par le navigateur. Vérifie le nom et la durée, puis clique sur **Armer** et **Lire**. Le curseur permet de se déplacer dans le fichier. **Pause** conserve l’armement. **Stop** revient au début et désarme. La fin et le remplacement du fichier exigent un nouvel armement.

La lecture continue quand le panneau se ferme. Le bouton **Séquences** indique alors la lecture audio. Le fichier reste dans le navigateur, sans téléversement, partage PRO DJ LINK ni commande de platine. Aucun changement de tempo lumière ou de timecode CDJ ne pilote ce lecteur.

## Sorties et compatibilité

Ce lot n’émet ni LTC ni MTC. Pour distinguer accès au média, chargement, déclenchement et signaux de synchronisation, consulte [l’étude de compatibilité CDJ et grandMA2](compatibilite-timecode-cdj.md). Les essais physiques sur banc isolé restent à faire.
