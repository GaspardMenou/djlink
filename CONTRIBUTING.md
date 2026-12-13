# Contribuer à DJ Link

Les retours de régie, tests, corrections de documentation et contributions au code sont bienvenus. Merci de respecter le [code de conduite](CODE_OF_CONDUCT.md). Les [formulaires GitHub](https://github.com/GaspardMenou/djlink/issues/new/choose) acceptent les retours en français ou en anglais.

## Reproduire un cas

1. Recherche une [issue existante](https://github.com/GaspardMenou/djlink/issues?q=is%3Aissue). Pour une faille potentielle, consulte [SECURITY.md](SECURITY.md) avant toute publication.
2. Précise le système, la version de DJ Link, la source de tempo et les étapes à reproduire. Indique si les observations viennent du simulateur, d’un rejeu ou d’un appareil physique.
3. Pour un problème visuel, essaie la grille et les bandes avec des titres longs. Pour un souci de tempo, note le deck master, l’état de lecture et les mesures côté réception si disponibles.

## Développer en local

Utilise un JDK 17 ou ultérieur, Python 3 et Node.js pour les tests JavaScript. Le premier build télécharge les dépendances depuis Maven Central. Les téléchargements vont dans `.tools/` et les résultats de compilation dans `target/`.

Dans une copie du dépôt, crée une branche depuis `main`. Si tu n’as pas les droits d’écriture, utilise un fork.

```sh
git switch -c fix/description-courte
python3 build.py
python3 scripts/build-demo.py
```

Sous Windows, utilise `python` si nécessaire. Pour examiner l’interface hors ligne, ouvre `target/DJ-Link-Simulateur.html`. Le simulateur autonome ne lance ni découverte réseau ni sortie lumière.

| Partie | Emplacement |
| --- | --- |
| Moteur Java, MIDI, OSC et API | [src/main/java/local/djlink](src/main/java/local/djlink) |
| Interface et rendu des waves | [src/main/resources/web](src/main/resources/web) |
| Lanceur macOS | [macos](macos) |
| Tests et données simulées | [src/test](src/test) |
| Paquets natifs | [Mac](README.md#construire-sur-mac), [Linux](README.md#linux), [Windows](README.md#windows) |

## Vérifier sa modification

- **Java et JavaScript** — lance `./check.sh` sur macOS ou Linux. Le script saute les tests JavaScript si Node.js est absent. Sous Windows, suis les étapes de compilation et de test du [workflow Windows](.github/workflows/windows.yml).
- **Interface** — lance `node src/test/browser-check.js`. Le test utilise Chrome sur Mac et Edge sous Windows. Sur Linux, indique le chemin du navigateur Chromium dans la variable `BROWSER`. Le test couvre 17 tailles de fenêtre.
- **Réseau et sorties** — utilise des données synthétiques pour les tests automatisés. Si tu as accès au matériel, suis la [fiche d’essai en régie](docs/recette-regie.md) en répétition et précise ce que tu as pu vérifier.

## Proposer une pull request

Vise une modification cohérente. Décris son impact et les vérifications faites ou encore à faire. Pour une régression, ajoute un test qui reproduit le cas lorsque c’est possible. Vérifie le diff avant envoi avec `git diff --cached --check`.

Ne joins pas de captures réseau brutes, de journaux de production, de médias, de secrets ou de données personnelles. Pour illustrer un problème visuel, privilégie le simulateur.

Le projet est sous [EPL-2.0](LICENSE). Conserve les mentions des auteurs et les licences applicables aux éléments que tu ajoutes. Pour changer une dépendance, vérifie sa version et ses notices, mets à jour [THIRD_PARTY.md](THIRD_PARTY.md) et contrôle le contenu de `META-INF/licenses/` dans le JAR assemblé. Les correctifs Beat Link se modifient dans [build.py](build.py). Le dossier `target/generated-sources/` est régénéré à la compilation.
