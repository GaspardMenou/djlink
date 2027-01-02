# Préparer la bêta 7 Windows

Cette procédure construit un app-image Windows x64 et un ZIP avec somme SHA256. Elle ne publie pas de release. Les anciens artefacts restent intacts : chaque lancement écrit dans un nouveau dossier `target/beta7-windows-*`.

## Build Windows natif

Depuis un Windows x64 avec Python 3, Node.js et un JDK 17 ou plus récent dans le `PATH` (`javac`, `jlink`, `jpackage`) :

```powershell
./build-windows.ps1
```

Le script compile le JAR, crée un runtime `jlink` neuf pour ce build, assemble l’image `DJLink`, vérifie l’exécutable, le runtime et les documents intégrés, puis produit :

- `target/beta7-windows-<identifiant>/DJLink-Windows-beta7.zip`
- `target/beta7-windows-<identifiant>/DJLink-Windows-beta7.zip.sha256`

Le ZIP contient `DJLink/DJLink.exe`, les sous-dossiers de l’image, `README.md`, `LICENSE` et `THIRD_PARTY.md` dans `DJLink/app`, ainsi que les documents Markdown de `docs/` dans `DJLink/app/docs/`. Garde l’arborescence entière lors de l’extraction.

Le workflow **Windows app** conserve les vérifications Java/JavaScript, la simulation navigateur, la vérification navigateur Edge et le contrôle de l’empreinte ZIP. Il dépose le ZIP et son SHA256 comme artefact Actions pendant 14 jours. Il ne crée ni ne modifie de release GitHub.

## Publication

Utiliser le ZIP et le fichier de contrôle produits par le même job Windows au commit de la version. Vérifier l’empreinte après téléchargement. L’ancien assemblage local de la bêta 4 sur Mac utilise un autre runtime et reste réservé aux essais.
