# DJ Link · Du Pi de scène à la régie web

**Plan proposé le 2 janvier 2027** · Point de départ [bêta 7](https://github.com/GaspardMenou/djlink/releases/tag/v1.1.0-beta.7) · [Étude des bibliothèques et des commandes CDJ](veille-pro-dj-link.md)

**Mise à jour du 2 janvier** · Fonctionnement autonome sans dépendance à ShowKontrol. La [vue Mix](../README.md#affichage-de-la-régie) est intégrée à la version de développement et le [comparateur de statuts v0](comparatif-protocoles.md) fonctionne hors ligne. Le format réseau Pi–PC reste à définir.

Le régisseur ouvre le site du Raspberry Pi, voit les platines et les machines, choisit sa référence lumière et retrouve son espace de travail. Fermer le navigateur ne doit pas arrêter le moteur. Pour une intro, il choisit un titre et une platine disponible, contrôle ce qui est effectivement chargé puis décide du départ. **La CDJ décode et joue le son.** Le câblage audio habituel de la platine vers le mixeur reste en place.

Ce document décrit une cible. La bêta 7 garde le moteur principal sur ordinateur. Son Pi collecte du MIDI, la Xone, des mesures USB et éventuellement Link via Carabiner. Son lecteur web lit sur le PC. Elle ne sert pas de fichiers aux CDJ et ne commande pas leur transport.

## Commencer maintenant avec le PC seul

**Aucun achat nécessaire pour les premiers lots.** La configuration disponible est un ordinateur seul. Les premiers développements viseront deux processus locaux, le moteur de simulation et le navigateur, puis le déploiement du même moteur sur le Pi. Pas de date de banc matériel fixée.

### Déjà essayable dans la bêta 7

Depuis la racine du dépôt, ces commandes produisent trois pages autonomes dans `target/`. Elles embarquent leurs données fictives. Ouvrir les fichiers dans un navigateur. Aucun serveur ni matériel connecté n’est nécessaire.

```sh
python3 scripts/build-demo.py
python3 scripts/build-demo.py --regie
python3 scripts/build-demo.py --sequences
```

| Fichier | Geste à essayer | Résultat attendu |
| --- | --- | --- |
| `DJ-Link-Simulateur.html` | Passer de quatre decks AZ à deux puis six CDJ et au profil hybride. | La disposition suit les lecteurs simulés. Le mode quatre decks représente l’AZ autonome. |
| `DJ-Link-Regie.html` | Comparer les sources à 150 et 148 BPM, sélectionner une référence puis observer sa validité. | Les horloges restent distinctes. Les événements de patterns sont fictifs. [Scénario chronométré](regie-live.md). |
| `DJ-Link-Sequences.html` | Sélectionner le morceau du CDJ 1, préparer dix secondes, armer le segment puis désarmer. | Le repère visuel suit le lecteur choisi. Il n’émet aucun timecode. Le lecteur de fichiers du navigateur est indépendant et peut produire du son sur le PC. |

Utiliser ces fichiers pour l’essai isolé. Basculer une application déjà en direct sur « Simulateur » ne coupe pas ses éventuelles sorties. Le parcours de commande d’une platine depuis la régie reste à développer.

### Trois démonstrations à construire sans matériel

1. **Serveur local sur boucle locale uniquement.** Le PC joue le rôle du futur Pi. Ouvrir deux profils de navigateur, désigner un opérateur, vérifier le refus de commande du second, fermer les vues puis retrouver la session du moteur. Le simulateur HTML actuel embarque son état dans la page et ne valide pas cette persistance.
2. **Régie personnalisable.** Créer une vue, déplacer un composant, enregistrer côté serveur puis exporter sur le PC. Relancer le moteur et vérifier les dispositions, le conflit de révision et l’absence de commande restaurée.
3. **CDJ et console fictives.** Fournir un catalogue factice et un lecteur simulé avec deux comportements de chargement, en pause ou avec lecture immédiate. Injecter une mauvaise piste, un lecteur occupé, une coupure et une réponse tardive. Contrôler qu’aucun départ supplémentaire n’est produit. Comparer les événements MA2 et MA3 dans un journal de test sans les émettre.

## Quand du matériel sera disponible

**Pour une première séance, viser un Pi et une seule CDJ.** L’AZ, une deuxième platine et les consoles lumière peuvent venir à d’autres séances. Les prototypes et les essais de simulation continuent sans matériel. La bêta 7 ne permet pas encore de tester le départ distant depuis DJ Link.

| Séance | À réunir | Ce que l’on peut conclure |
| --- | --- | --- |
| 1 · Serveur | PC, Raspberry Pi 4 ou 5, alimentation adaptée, microSD dédiée de 8 Go ou plus, câble Ethernet. Écran HDMI ou clé FAT32 de confiance pour le [premier accès](image-pi.md). | Dès la bêta 7, démarrage physique, page HTTPS, appairage, coupure, redémarrage, retour sur câble direct. Le test du moteur de platines sur Pi attend le lot B. |
| 2 · Une platine | Ajouter une CDJ-3000 ou 3000X, une clé préparée dans rekordbox avec un titre de test autorisé, un switch Ethernet privé et les câbles. Noter le firmware et Auto Cue. | Observations depuis le PC en bêta 7 puis comparaison au Pi. Sur le prototype autorisé, tester séparément chargement, départ et confirmation. Un seul modèle qualifié à la fois. |
| 3 · AZ | Remplacer la CDJ par un XDJ-AZ autonome. Réunir ensuite AZ et lecteur externe pour le mode mixte. | Vérifier quatre decks internes, puis deux internes avec un ou deux lecteurs externes. Aucun deck fantôme. |
| 4 · Partage | Deux lecteurs reliés au même switch pour le trajet clé du lecteur A → lecteur B. Pour le trajet fichier du Pi → CDJ, une seule platine suffit une fois le serveur média disponible. | Distinguer lecteur qui possède le média, lecteur qui joue et serveur de commande. |
| 5 · Autres fonctions | Xone:96 et machine autonome pour les entrées live. Console ou onPC avec les interfaces adaptées pour la lumière. Récepteur de mesure isolé pour le son. | Vérifier séparément le mixeur, le transport MIDI/Link et la précision à la réception. Aucun de ces appareils n’est requis pour vérifier la page web du Pi. |

Pour le premier essai CDJ, mettre PC, Pi et platine sur le même switch technique isolé. Si la liaison Pi–PC doit rester un câble direct dédié, ajouter un adaptateur Ethernet au Pi pour le réseau des lecteurs et prévoir la visibilité du PC sur ce réseau tant qu’il héberge le moteur. Garder la diffusion isolée et les sorties de spectacle débranchées. Ne pas modifier le firmware pour les besoins de l’essai. Renseigner une [fiche par configuration](banc-regie.md).

## 1. Architecture proposée

```text
Réseau des lecteurs                         Réseau privé de régie
CDJ / XDJ-AZ ── switch ── Ethernet A ┐
                                     │
MIDI / Xone ─────────────── USB ── Raspberry Pi ── Ethernet B ── navigateur PC
Link via Carabiner ────────────────┘     │                  └── écrans de suivi
                                         └── sortie dédiée ── console lumière

CDJ ── audio existant ── mixeur
```

- **Deux réseaux séparés** — prévoir une seconde interface Ethernet, par exemple USB, lorsque le câble vers la régie est dédié. Sur un seul LAN technique privé, un switch commun peut suffire. Ne jamais relier les deux segments par un pont implicite. Ne jamais connecter X:LINK à Ethernet. L’Auto-IP de la [bêta 7](image-pi.md) concerne le lien de régie. Tester indépendamment le réseau des lecteurs.
- **Un moteur actif** — sur le Pi, un seul propriétaire de la découverte, des identités PRO DJ LINK, du temps et des sorties. Réutiliser [PlayerNetwork](../src/main/java/local/djlink/PlayerNetwork.java), [SourceState](../src/main/java/local/djlink/SourceState.java) et [LightReference](../src/main/java/local/djlink/LightReference.java). Garder le PC autonome comme mode séparé. Pour changer de moteur, désarmer, arrêter l’ancien, confirmer l’absence de doublon puis sélectionner à nouveau la référence. Aucun démarrage de secours implicite.
- **Un seul accès web contrôlé** — prolonger [l’administration HTTPS](../pi/server.py) et son premier accès physique. Le moteur écoute localement derrière ce service. Le [serveur actuel](../src/main/java/local/djlink/DjLink.java) écoute sur toutes les interfaces au port 8080 et réserve ses commandes à la boucle locale. Ne pas exposer ce port sur le Pi. Ne pas transformer les droits locaux en accès distant par un simple relais HTTP.
- **Sorties physiques** — identifier pour chaque destination l’hôte qui porte le port MIDI, l’interface audio ou la liaison OSC. Si le MIDI reste à la régie, prévoir un équipement dédié ou un petit service de sortie authentifié. Dans ce dernier cas le PC assure aussi cette fonction. Une architecture entièrement pilotable par navigateur demande que les sorties critiques survivent à la fermeture du PC.
- **Limite de la première version** — aucun service Internet nécessaire. Les fichiers d’un éventuel serveur média sont importés explicitement par l’opérateur. Un catalogue de scène ne doit jamais aspirer les supports des artistes.

## 2. Lots de réalisation et critères de sortie

Les identifiants ci-dessous organisent le travail. Aucune date de livraison ni version de publication n’est engagée.

| Lot | Livrable | Dépendance et preuve attendue |
| --- | --- | --- |
| A · Référence et simulateur | Figer les états de la bêta 7, les traces synthétiques et la matrice des capacités. Représenter un lecteur absent, occupé, à l’arrêt et en lecture. | Commencer ici. Rejouer A et B de la [fiche de banc](banc-regie.md) séparément en simulation. Vérifier les scénarios 1/2/6 CDJ et le duo 150/148 BPM. Conserver les limites du matériel non observé. |
| B · Serveur Pi en lecture seule | Extraire le cycle de vie du moteur Java des lanceurs desktop. Déployer un service supervisé sur Pi 4/5 ARM64. Raccorder les entrées locales du Pi sans faire tourner en parallèle une seconde passerelle pour les mêmes sources. | Après A. Fermer et rouvrir le PC, retirer le réseau régie, rétablir DHCP et Auto-IP. Aucune perte de l’identité des lecteurs restés en ligne. Vérifier mémoire, température, redémarrage et journaux bornés. |
| C · Site web et permissions | Pages distinctes, navigation, état du réseau, rôles, observation multi-écrans, contrôle exclusif. L’accès administrateur actuel sert de base. | Maquettes et simulation dès A, branchement après B. Essayer deux navigateurs, expiration, révocation, accès en lecture seule et reconnect. Aucun droit de commande par simple changement de menu. |
| D · Espaces personnalisés | Bibliothèque de composants, placement libre sur grille, redimensionnement, sauvegardes serveur et PC. | Après C. Tester deux modifications simultanées, restauration, ancien format, écran étroit et perte du Pi pendant une sauvegarde. Aucun rappel de sortie. |
| E · Platines et médias | Parcours de chargement entièrement simulé, puis capacités qualifiées séparément sur une platine dédiée. Étude indépendante du service de médias Pi. | Simulateur dès A. Commandes après B et C, preuve de compatibilité et autorisation locale sur banc isolé. Le suivi reste utilisable même si toutes les commandes sont bloquées. |
| F · Lumière | Maintien du profil grandMA2, nouveau profil grandMA3 et récepteur de test. Étude LTC/MTC à part. | Après A, B et C. Aucun double tempo, armement par destination, perte de source et reprise manuelle vérifiés avant tout essai de console. |
| G · Qualification | Dossier par matériel, firmware et topologie, essai sous charge puis répétition encadrée. | Valider chaque fonction indépendamment. Les fonctions non prouvées restent désactivées. Démontrer le retour à la bêta 7 sans perte des profils ni doublon réseau. |

**Premier incrément utile** — ouvrir, depuis le PC, la page des quatre lecteurs simulés servie par le Pi. Débrancher le PC, le rebrancher et retrouver la session du moteur encore active. Réaliser cette preuve sans sortie lumière, sans commande artiste et sans deuxième moteur. Elle permet de tester l’architecture avant les fonctions dépendantes des firmwares.

## 3. Naviguer et composer sa régie

| Mode d’affichage | Pages du menu | Usage |
| --- | --- | --- |
| Essentiel | Direct, Platines | BPM, lecteur suivi, état de lecture, progression, formes d’onde, alertes. |
| Régie | Essentiel + Live, Mixeur, Lumière | Sources simultanées, décalages, projections, faders, niveaux et choix explicite de la référence. |
| Avancé | Régie + Médias, Séquences, Diagnostics, Configuration | Préparation de titres, routage, tests, sessions, appareils et journaux selon les droits. |
| Personnalisé | Mes vues, avec accès aux pages autorisées | Plusieurs dispositions nommées par spectacle, poste ou format d’écran. |

- Séparer la **complexité de l’affichage** des droits **observation**, **exploitation** et **administration**. Une seule session d’exploitation détient la commande. Tout transfert est visible et explicite. L’accès à l’administration n’arme aucune sortie.
- Afficher sur chaque page le serveur, la fraîcheur des données, la référence et les destinations armées. Signaler immédiatement les données périmées, même en mode simplifié. Un changement de page ne pilote aucun appareil.
- Permettre le glisser-déposer, le déplacement au clavier et les commandes tactiles. Prévoir alignement, annulation, duplication, aperçu par taille et verrouillage de la disposition pendant l’exploitation. Garder les alertes indispensables hors de la zone masquable.
- Chaque vue contient une version de schéma, un identifiant, un nom, une révision serveur, les composants autorisés, leurs options et leur position par largeur d’écran. Enregistrer des rôles de sources, jamais des autorisations, des secrets, un état armé ou une commande à rejouer.
- Sauvegarder sur le Pi par écriture atomique. Conserver une copie locale du dernier état dans le navigateur et permettre un export/import JSON explicite sur le PC. Une révision concurrente propose un choix entre recharger et créer une copie. Hors ligne, une modification reste un brouillon. Une reconnexion ne publie rien sans accord.
- Valider les fichiers importés côté serveur. Un composant inconnu devient un emplacement indisponible. Interdire scripts et URL arbitraires. Un composant visant un appareil absent garde sa place sans sélectionner un autre appareil.

## 4. Contrat entre moteur, site et sorties

**Lectures.** Conserver les champs utiles de [l’API hybride](regie-hybride.md). Publier un instantané complet au démarrage puis les changements ordonnés. Chaque message porte session du serveur, séquence, identité et génération de la source, âge, validité, capacités et origine. Redemander un instantané après trou ou redémarrage. Charger les formes d’onde à part, par version du média. Un navigateur lent ne doit jamais ralentir la planification des beats.

**Écritures.** Séparer profils, réglages, commandes CDJ et armement lumière. Vérifier côté serveur les droits, l’origine web, le détenteur de la commande, l’identité et la session ciblées, la révision, le délai de validité et l’identifiant unique de requête. Refuser les doublons. Journaliser la décision et l’état réellement observé, sans secret. Après un délai ambigu, afficher « état inconnu », relire et exiger une nouvelle décision de l’opérateur.

**Pertes et reprises.** La perte du navigateur laisse les sources locales actives. Elle invalide les commandes en attente et interdit un nouveau départ. Une régie qui disparaît n’envoie pas Stop à l’artiste. En cas de disparition d’une source, suspendre uniquement les sorties qui en dépendent. Ne jamais basculer automatiquement le master. Un redémarrage du moteur laisse les séquences et sorties désarmées. Toute sortie distante doit expirer localement si les états ne sont plus frais.

## 5. Parcours « jouer sur la CDJ »

Le premier essai utilise un titre de test autorisé déjà accessible à la platine. La disponibilité d’un fichier stocké uniquement sur le Pi sera testée ensuite. [Justification par modèle et par bibliothèque](veille-pro-dj-link.md).

1. **Choisir la cible.** Afficher modèle, firmware connu, numéro, session, titre courant et activité. Accepter uniquement une platine expressément réservée au test, disponible et identifiée sans conflit. Interdire le remplacement d’un morceau en lecture. Une indication hors antenne ne suffit pas à autoriser l’action.
2. **Choisir le titre.** Vérifier sa bibliothèque, le lecteur hôte, le support, son identifiant et sa disponibilité. En cas de retrait de la clé ou de changement de session, invalider la sélection. Ne jamais choisir un morceau par son seul nom.
3. **Charger avec confirmation.** Un chargement peut lancer le son selon les réglages. Si la pause après chargement n’est pas qualifiée, interdire le mode « préparer puis partir ». Attendre la confirmation du titre et du transport par la platine. En cas de lecture déjà démarrée, ne jamais envoyer un deuxième départ.
4. **Armer puis lancer.** Le bouton de lecture distante apparaît uniquement pour une combinaison validée de matériel, firmware, source et mode. Un armement vise un seul titre et une seule session, puis expire. Si nécessaire, afficher « départ manuel sur la platine ». Qualifier Pause, Stop et Cue séparément.
5. **Observer.** Distinguer « demande envoyée », « titre confirmé », « lecture et progression observées » et « son mesuré ». Une perte de réponse interdit toute répétition automatique. Le changement de master lumière ne change pas la platine commandée.
6. **Héberger un fichier sur le Pi.** Tester d’abord l’import sur un stockage dédié avec quota et contrôle de format, puis l’apparition du catalogue, le chargement, la recherche temporelle et la lecture intégrale. Vérifier deux lecteurs simultanés et le retrait d’une source. Protéger les fichiers d’origine de toute écriture. Si ce trajet échoue, garder les titres disponibles sur clé ou via rekordbox.

## 6. Consoles et exploitation hybride

- **grandMA2** — conserver la note MIDI par beat et le profil actuel. Tester la référence verrouillée, le passage entre sources et la reprise sur une copie de show. [Recette grandMA2](banc-regie.md).
- **grandMA3** — préparer un profil [OSC](https://help.malighting.com/grandMA3/2.4/HTML/remote_inputs_osc.html) avec destination, port, préfixe et correspondances explicites. Le flux générique `/djlink/*` ne prouve pas qu’un [Speed Master](https://help.malighting.com/grandMA3/2.5/HTML/masters_speed.html) le suit. Valider d’abord les types et valeurs sur un récepteur fictif, puis le résultat sur une console ou onPC de version identifiée. Garder la réception de commandes générales désactivée par défaut.
- **Timecode** — conserver les [repères visuels](sequences.md). Étudier LTC et MTC comme sorties indépendantes du tempo, avec lecteur, média, segment, cadence et décalage explicites. Pause, saut, boucle, fin, perte et changement de titre doivent désarmer sans relance. Mesurer l’écart au récepteur avant toute promesse.
- **LIVE** — garder les [projections rythmiques](regie-live.md), la lecture seule de [Link](ableton-link.md) et les [mesures Xone](mesures-xone.md). Qualifier la présence de Carabiner sur ARM64 et sa distribution avant inclusion. Les vrais clips, patterns et transitions ne s’affichent qu’avec une source qui les confirme. Le contrôle du master audio du mixeur est hors périmètre.

## 7. Preuves de livraison et retour arrière

| Contrôle | Critère de décision |
| --- | --- |
| Parité fonctionnelle | Même entrée pour Java stable, amont et éventuel adaptateur Rust, à tour de rôle. Comparer statuts, source du média, titre, grille, position, couleurs, expirations et événements. Aucun lecteur fantôme, aucun double beat. Une différence inexpliquée bloque le remplacement. |
| Coût sur le Pi | Même matériel ARM64, mêmes fichiers, même cadence et même charge. Comparer 1, 2 et 6 lecteurs puis 1 h hybride. Relever démarrage, mémoire, CPU, température, dérive, pertes, p50/p95/p99/max et gigue. Comparer à périmètre fonctionnel égal. [Méthode](qualification-logicielle.md). |
| Réseau | Départ sans DHCP, retour du DHCP, plusieurs cartes, câble retiré, redémarrage du Pi ou du PC, retard, congestion, pertes, ordre inversé, doublons, certificat révoqué. Vérifier les états expirés, les droits et la reprise manuelle. |
| Matériel | XDJ-AZ autonome puis AZ avec deux lecteurs externes, 3000 et 3000X séparées, Xone USB et machine autonome. Consigner versions, réglages, modèle, source du média et résultat de chaque action. Ne pas extrapoler d’un appareil à l’autre. |
| Réception | Hors spectacle, diffusion isolée, DMX débranché, commande manuelle disponible. Sur une même horloge mesurer position, son et réaction lumière avec le [guide de réception](mesure-reception.md). À 25 images/s, une image vaut 40 ms. C’est une unité de comparaison, aucune précision de cet ordre n’est garantie. |

Conserver une carte de secours et la version de bureau correspondante. Sauvegarder les profils avant migration. En cas de régression, désarmer les sorties, arrêter le nouveau moteur, rétablir le couple compatible et vérifier les identités avant reprise. Ne jamais dupliquer les certificats en clonant une carte initialisée. Les essais physiques et la répétition font l’objet d’une décision distincte.
