# DJ Link en régie — essai avant diffusion

Pour le lot 6, remplir la [fiche de banc hors spectacle](banc-regie.md) pour chaque configuration, à froid puis en répétition encadrée.

Essai à réaliser en répétition avec les platines et le poste de régie. Pour les CDJ, utiliser la [version compilée avec la prise en charge des CDJ](../README.md#brancher-les-cdj). Utiliser un moniteur MIDI et un récepteur OSC de test pour comparer les messages effectivement reçus aux compteurs de DJ Link. Laisser le Mixer en mode live.

Noter la date, la version du firmware, le système, la version exacte du logiciel (tag ou commit et modifications locales), le nom du port MIDI et le mode de liaison. Pour une archive Windows, relever aussi son empreinte avec `Get-FileHash .\DJLink-Windows-beta6.zip`.

| Essai | Manipulation | Résultat attendu |
| --- | --- | --- |
| Démarrage | Extraire le ZIP dans un nouveau dossier. Ouvrir DJLink.exe avant de brancher l’AZ en Ethernet. Charger deux titres sur USB 2. | Edge ouvre la régie. Les sorties restent coupées. Les quatre decks remontent, avec les bons titres et waves pour les deux morceaux. |
| Tempo | Sur une piste à 120 BPM stables, sélectionner le master automatique, MIDI Clock et OSC. Compter sur huit intervalles de beat complets, du premier beat inclus au neuvième exclu. | La référence est de 192 ticks MIDI. Comparer les temps d’arrivée, le BPM et le numéro du deck reçus en OSC. Relever tout écart et le reproduire sur plusieurs mesures. |
| Passage du master | Utiliser deux tempos distincts sans synchronisation. Transférer le master de 1 à 2, puis de 2 à 1. Répéter en mettant l’ancien master en pause juste après le passage. | Le badge, `/api/bpm` et le récepteur suivent le nouveau master. Relever le délai, les beats doublés ou absents et toute différence selon le sens de bascule. |
| Perte de l’AZ | Débrancher uniquement le câble du lecteur pendant cinq secondes, puis le reconnecter. Laisser le moteur et le récepteur actifs. | La clock s’arrête après expiration des états (deux secondes au maximum, hors délai système). Le BPM de sortie disparaît. La reprise suit un master valide, sans rafale de ticks. Les quatre états reviennent. |
| Perte MIDI | Débrancher l’interface MIDI pendant la lecture. Actualiser les ports. Rebrancher, vérifier la destination et réappliquer les sorties. | Si le pilote signale une erreur d’envoi, l’indicateur la montre et le compteur MIDI s’arrête. OSC continue. Vérifier la reprise sur le bon port et un nouveau START. Signaler séparément un pilote qui accepte les envois sans les transmettre. |
| Perte du serveur | Dans un second navigateur sur le LAN, ouvrir la régie, puis fermer le moteur sur le PC et le relancer. | Le navigateur indique la perte de connexion, retire les anciennes mesures réseau puis affiche les nouvelles. Vérifier que les sorties du moteur redémarrent désactivées. |

Pour chaque anomalie, conserver l’heure, les decks concernés, le résultat observé côté réception et l’extrait correspondant du journal local. Si un deck reste muet après reconnexion, comparer les statuts standard et Lighting de ce deck. Les captures brutes restent locales.

**Décision de diffusion proposée.** Reporter la publication si la source de tempo est erronée, si des impulsions persistent après perte de la source ou si la reprise change de destination sans intervention. Consigner séparément les essais non réalisés.

## Essai des CDJ-3000 et CDJ-3000X

Commencer avec les sorties coupées. Relever le modèle, le firmware et le Player No. de chaque platine. Essayer chaque modèle seul, puis les deux ensemble. Les tests logiciels utilisent des données synthétiques. Ce protocole reste à valider sur matériel.

| Étape | Contrôle en régie |
| --- | --- |
| Détection | Brancher les lecteurs par Ethernet. Vérifier modèle, adresse et numéro dans **Réseau**. Si la configuration le permet, inclure les numéros 5 et 6. |
| Catalogue | Charger un titre analysé depuis une clé locale sur chaque modèle. Comparer titre, artiste, durée, wave et cues. Refaire le test en chargeant la clé de l’autre platine via LINK. Vérifier `sourcePlayer` dans `/api/state`. Utiliser une bibliothèque compatible avec le firmware de chaque lecteur. |
| Transport | Tester lecture, pause, saut à un hot cue, marche arrière et boucle courte. Comparer la position à l’écran de la platine. Relever si la position est reçue, estimée ou absente. Contrôler les bornes dans **Réseau → Boucles en direct**. |
| Tempo | Reprendre les essais de tempo et de passage du master ci-dessus. Forcer ensuite un deck, changer le master et vérifier que le récepteur suit toujours le deck choisi. |
| Départ et retour | Utiliser des pistes locales indépendantes. Éteindre normalement la platine secondaire, puis la rallumer. Le master doit conserver son tempo sans nouveau START. Couper ensuite la source forcée et vérifier l’arrêt de la clock à expiration des états. |
| Réseau mixte avec AZ | Si le matériel le permet, activer le mode PRO DJ LINK de l’AZ et utiliser les lecteurs externes sur les numéros 3 et 4. Contrôler la provenance de chaque état et le passage de master. Refaire l’essai sur les quatre decks internes de l’AZ seul. |

Conserver les captures localement. Éviter de débrancher le réseau pendant un partage de morceaux, conformément au [manuel AlphaTheta, page 32](https://downloads.support.alphatheta.com/manuals/dj-players/CDJ-3000X/CDJ-3000X_DRI1956B_manual.pdf#page=32).

## Essai ciblé des boucles sur XDJ-AZ

1. Sur le poste serveur, charger un titre et ouvrir **Réseau → Boucles en direct**. Noter le deck, le firmware et le modèle. Cocher **Boucles du lecteur uniquement** pour isoler les informations reçues.
2. Cliquer sur **Capturer 20 s**. Laisser tourner trois secondes. Déclencher une boucle de quatre temps, la diviser par deux après cinq secondes, puis la quitter après cinq autres secondes.
3. Noter le moment de chaque geste. Relever à chaque étape la taille et le format du statut, le voyant de boucle, les bornes éventuelles et les numéros des octets qui changent. Vérifier si le cadre apparaît avant le premier retour.
4. Répéter à un autre endroit, puis avec une boucle manuelle. Comparer les journaux locaux. Un octet qui varie pendant une transition reste une piste tant que la relation ne se répète pas.
