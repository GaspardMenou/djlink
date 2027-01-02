"""Pack the offline PC simulator from a clean npm ci and npm run build."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / 'target/DJ-Link-V2-PC.zip'
OUTPUT.parent.mkdir(exist_ok=True)
with ZipFile(OUTPUT, 'w', ZIP_DEFLATED) as archive:
    for name in ['package.json', 'web/index.html', 'dist/app.js', 'dist/app.css', 'README.md']:
        archive.write(ROOT / name, name)
    for folder in ('src', 'web', 'node_modules/ws'):
        for file in sorted((ROOT / folder).rglob('*')):
            if file.is_file() and file != ROOT / 'web/index.html':
                archive.write(file, file.relative_to(ROOT))
    archive.write(ROOT.parent / 'LICENSE', 'LICENSE.txt')
    for lib in ('react', 'react-dom', 'lucide-react', 'scheduler', 'qrcode.react'):
        archive.write(ROOT / 'node_modules' / lib / 'LICENSE', 'licenses/' + lib + '.txt')
    archive.writestr('Lancer DJ Link.cmd', '@echo off\r\ncd /d "%~dp0"\r\nnode src/start.ts\r\npause\r\n')
    archive.write(ROOT / 'Lancer DJ Link.command', 'Lancer DJ Link.command')
    archive.writestr('LIRE-MOI.txt', ("""DJ Link V2 · Alpha 1 · Simulation sur PC

Extraire toute l'archive. Node.js 22.18 ou version LTS plus récente est nécessaire.
Windows : ouvrir « Lancer DJ Link.cmd ». Mac : ouvrir « Lancer DJ Link.command ».
Depuis un terminal dans le dossier extrait, la commande est node src/start.ts
Ouvrir http://127.0.0.1:8282 dans le navigateur. Laisser le terminal ouvert.
Dans Configuration, cliquer sur « Piloter la simulation » pour activer les commandes. Ouvrir un autre onglet pour le suivi.
Pour arrêter le serveur, faire Ctrl+C dans le terminal.

Molette sur une piste pour zoomer sur toutes les pistes de cet écran, double-clic pour réinitialiser. S pour la vue Scène.
Les faders verts à droite des ondes suivent les positions connues, sans commande physique.
Dans Configuration > Mixeur et entrées, régler les faders et les témoins ON AIR de la simulation indépendamment.
Quatre platines fictives sans son ni sortie physique. Partage désactivé au démarrage.
Pour un iPad sur le même réseau privé, ouvrir Configuration > Tablette et scanner le QR code.
Lecture seule par HTTP non chiffré. Arrêter le partage pour invalider le lien. Voir README.md.
Mon écran > Personnaliser > Réglages du module > Source permet de suivre une paire ou les platines ON AIR.
Entrées MIDI USB et LINK passif facultatives. Voir README.md pour les limites et le lancement.
Dans Cabine, Activer les faders prend la main sur la simulation. Les entrées physiques restent en lecture seule.
Dans Mon écran, les réglages de chaque module donnent accès au format Compact et au choix des voies du mixeur.
Dans Mon écran > Personnaliser, glisser les modules et ajuster leur taille par le coin.
Garder ici enregistre dans ce navigateur. Publier partage la vue sur le serveur.
Les deux flèches permettent d’exporter et d’importer un fichier sur le PC.
Sources et instructions de développement : https://github.com/GaspardMenou/djlink/tree/v2/v2
""").replace('\n','\r\n').encode('utf-8-sig'))
print(OUTPUT)
