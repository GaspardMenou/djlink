# Obtenir de l’aide

## Choisir le bon canal

| Besoin | Où aller |
| --- | --- |
| Essayer les CDJ-3000 et CDJ-3000X | [Compiler et brancher les CDJ](README.md#brancher-les-cdj) · [Simuler deux ou six platines](README.md#affichage-de-la-régie) |
| Installer la bêta 4 pour XDJ-AZ | [Versions et téléchargements](https://github.com/GaspardMenou/djlink/releases) |
| Poser une question | [Rechercher une réponse](https://github.com/GaspardMenou/djlink/issues?q=is%3Aissue), puis [ouvrir une question](https://github.com/GaspardMenou/djlink/issues/new?template=question.yml) |
| Signaler un dysfonctionnement | [Formulaire de bug](https://github.com/GaspardMenou/djlink/issues/new?template=bug.yml) |
| Demander une amélioration | [Proposition](https://github.com/GaspardMenou/djlink/issues/new?template=feature.yml) |
| Signaler une vulnérabilité ou un abus | [Sécurité](SECURITY.md) ou [code de conduite](CODE_OF_CONDUCT.md) |

## Vérifications rapides

**Le lecteur est introuvable.** Vérifie que le poste et les lecteurs sont sur le même réseau Ethernet de confiance et que l’application peut accéder au réseau local. Ferme les autres moniteurs susceptibles d’occuper les ports UDP 50000 à 50002. Consulte ensuite le panneau **Réseau**. Pour les [CDJ-3000 et CDJ-3000X](README.md#brancher-les-cdj), vérifie la version installée et attribue un numéro distinct à chaque platine.

**Un téléphone ne voit pas la régie.** Vérifie d’abord que [la page locale](http://localhost:8080/) s’ouvre sur le poste serveur. Sur le téléphone connecté au même réseau, utilise `http://ADRESSE_DU_SERVEUR:8080/`. Les sorties se règlent depuis le poste serveur.

**Les waves manquent.** Vérifie si le titre et la source sont identifiés, puis compare avec un autre morceau analysé. Le **Simulateur** permet d’isoler un souci d’affichage sans brancher de lecteur. Les sorties déjà actives du moteur en direct continuent pendant la simulation.

**La lumière ne suit pas le tempo.** Contrôle le deck de référence, son état de lecture, la destination et les compteurs d’envoi. Un compteur OSC ne confirme pas la réception. Reproduis le problème en répétition avec la [fiche d’essai](docs/recette-regie.md).

**Le mixer ne donne aucun niveau.** Le voyant ON AIR indique le routage. La liaison Ethernet actuellement utilisée ne fournit pas de mesure de niveau exploitable. Les valeurs du mode démo sont fictives.

## Avant de publier

Indique la version de DJ Link, le système, le matériel et le firmware si tu les connais. Pour un problème visuel, ajoute la taille de la fenêtre, le zoom et la disposition. Une courte suite d’étapes et le résultat observé valent mieux qu’un journal complet.

Les issues sont publiques. Retire les adresses IP et MAC, les chemins personnels, les identifiants de morceaux et les informations sur le lieu ou les artistes. Garde les captures PCAP, les journaux JSONL et les exports de session en local.
