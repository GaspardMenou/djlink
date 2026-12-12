# Préparer la bêta 4 Windows

Cette procédure construit un app-image Windows x64 et un ZIP avec somme SHA256. Elle ne publie pas de release. Les anciens artefacts restent intacts : chaque lancement écrit dans un nouveau dossier `target/beta4-windows-*`.

## Build Windows natif

Depuis un Windows x64 avec Python 3, Node.js et un JDK 17 ou plus récent dans le `PATH` (`javac`, `jlink`, `jpackage`) :

```powershell
./build-windows.ps1
```

Le script compile le JAR, crée un runtime `jlink` neuf pour ce build, assemble l’image `DJLink`, vérifie l’exécutable, le runtime et les documents intégrés, puis produit :

- `target/beta4-windows-<identifiant>/DJLink-Windows-beta4.zip`
- `target/beta4-windows-<identifiant>/DJLink-Windows-beta4.zip.sha256`

Le ZIP contient `DJLink/DJLink.exe`, les sous-dossiers de l’image, `README.md`, `LICENSE` et `THIRD_PARTY.md` dans `DJLink/app`, ainsi que les documents Markdown de `docs/` dans `DJLink/app/docs/`. Garde l’arborescence entière lors de l’extraction.

Le workflow **Windows app** conserve les vérifications Java/JavaScript, la simulation navigateur, la vérification navigateur Edge et le contrôle de l’empreinte ZIP. Il dépose le ZIP et son SHA256 comme artefact Actions pendant 14 jours. Il ne crée ni ne modifie de release GitHub.

## Assemblage de préparation sur Mac

Si le JAR local final est prêt, on peut préparer un ZIP d’essai en reprenant le lanceur et le runtime Windows x64 de `target/windows-metadata/DJLink-Windows.zip` :

```sh
python3 scripts/assemble-windows-beta4-test.py --jar target/djlink-1.1.0.jar
```

Le script exige que le SHA256 du ZIP source concorde avec le manifeste et l’empreinte locale attendue. Il vérifie les signatures PE x64, le lanceur jpackage et la version Java du runtime. Il remplace seulement le JAR et les documents courants d’application, conserve le runtime Windows source, puis relit le ZIP produit et écrit son propre `.sha256`. Le résultat est créé dans un nouveau dossier `target/beta4-local-windows-test-*`, nommé `DJLink-Windows-beta4-Mac-assembly-UNTESTED.zip`.

Cet assemblage sur Mac sert à préparer un paquet avec le JAR final. Il ne lance pas et ne teste pas l’EXE, ne reconstruit pas le runtime Windows, et ne remplace pas le build natif Windows x64 ni sa validation sur le PC de régie. Ne pas le présenter comme artefact testé ou le publier comme release.
