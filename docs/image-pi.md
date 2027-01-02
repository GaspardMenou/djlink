# DJ Link Pi · Installation Ethernet

L’image **DJLink-Pi-arm64-beta6.img.xz** vise les Raspberry Pi 4 et 5 ARM64. Elle contient le moteur de passerelle Java, l’administration HTTPS et les dépendances. Aucun téléchargement supplémentaire sur scène. La configuration se fait sur le réseau technique privé. Le matériel reste à qualifier [sur banc hors spectacle](banc-regie.md).

## Préparer la carte

1. Depuis la [page des versions](https://github.com/GaspardMenou/djlink/releases), télécharge l’image et son fichier `.sha256`. Compare leur empreinte, par exemple avec `shasum -a 256 -c DJLink-Pi-arm64-beta6.img.xz.sha256` dans le dossier du téléchargement.
2. Prends une microSD dédiée de 8 Go ou plus. Dans [Raspberry Pi Imager](https://www.raspberrypi.com/software/), choisis une image personnalisée et le fichier `.img.xz`. Vérifie le support de destination avant l’écriture qui efface son contenu. Ignore la personnalisation du système. Ne crée ni utilisateur, ni accès SSH, ni profil Wi-Fi.
3. Relie le **port Ethernet du Pi** et le PC à un même réseau filaire isolé disposant d’un serveur DHCP. Un câble direct ou un switch seul ne fournit pas de bail DHCP. Le port X:LINK du mixeur n’est jamais une prise réseau. Branche la Xone en USB uniquement.

## Récupérer le premier accès

Choisis une méthode avant la mise sous tension.

- **Avec écran** · branche un écran HDMI sur le Pi pour lire le code et l’empreinte HTTPS sur sa console locale.
- **Sans écran** · prépare une clé USB de confiance avec une partition FAT32 dont le nom de volume est `DJLINK`. Place à sa racine un fichier vide nommé exactement `DJLINK-SETUP.TXT`. Vérifie qu’il n’y a aucun ancien `DJLINK-ACCESS.TXT`. Branche la clé au Pi. Une fois la page HTTPS disponible, attends la fin d’activité de la clé puis lis `DJLINK-ACCESS.TXT` sur ton PC. L’exporteur n’écrase jamais un fichier existant. Si le fichier est absent, vérifie le nom, le marqueur et le format du volume, puis réinsère la clé.

Garde le Pi, sa carte et la clé sous contrôle. Le premier accès permet de prendre la main sur la passerelle. Utilise une seule clé marquée à la fois. Cette procédure ne requiert aucun mot de passe commun aux appareils.

## Autoriser la régie

1. Ouvre **https://djlink-pi.local:8444/** dans un profil de navigateur permanent sur le PC choisi. Avant d’accepter le certificat local et de saisir le code, compare son empreinte SHA-256 complète à celle affichée sur l’écran du Pi ou fournie via la clé. Si elles diffèrent, arrête la procédure. Si le nom est introuvable, vérifie le bail DHCP, le service mDNS du PC et l’absence d’un autre Pi portant le même nom. Préfère ce nom stable à l’adresse IP qui peut changer.
2. Saisis le code à usage unique et choisis le mot de passe d’administration. Le navigateur est reconnu par un cookie lié à cette adresse. Garde le même profil, le même nom d’hôte et ses cookies. Après activation, efface les deux fichiers de la clé. Le code est invalidé et la console s’efface.
3. Dans DJ Link sur le PC, ouvre **Entrées → Raspberry Pi**, choisis l’interface filaire et lance **Rechercher**. Sur le PC, choisis le Pi et confirme son code. Dans la page du Pi, vérifie les trois premiers groupes et saisis le dernier groupe affiché par DJ Link avant d’autoriser ce PC. Le navigateur administrateur et la régie autorisée sont deux autorisations distinctes. Révoque la régie précédente avant d’en associer une autre.
4. Configure explicitement les entrées dans la gestion du Pi. Vérifie leur disponibilité et l’état de la liaison. Les [mesures audio Xone](mesures-xone.md) sont facultatives. La [procédure manuelle avec fichiers de certificats](entrees-midi-et-pi.md) reste distincte de cet appairage.

Le Pi renouvelle son adresse par DHCP. La découverte utilise UDP 38443. Le Pi appelle la régie en TLS sur TCP 8443 et la gestion du Pi écoute sur TCP 8444. Autorise ces flux sur le réseau technique uniquement, sans publication Internet. Le Pi garde les identités et réglages sous `/var/lib/djlink`. Le PC garde son identité dans `.djlink/stage` sous le dossier personnel de l’utilisateur. Le réseau sert à retrouver les adresses. L’identité de la machine repose sur son certificat, même si son bail DHCP change. La recherche expire après deux minutes. Si tu changes de carte Ethernet, révoque puis oublie l’association et recommence sur cette carte. Ne clone jamais une carte déjà initialisée vers un autre Pi.

Après une coupure Ethernet, laisse les deux services actifs. Ils recherchent automatiquement le pair enregistré sur la carte sélectionnée. Vérifie la nouvelle session avant de reprendre une référence lumière explicite. Après perte USB MIDI, rebranche le périphérique, actualise la liste des ports et utilise **Confirmer les entrées** sur la page du Pi. Les niveaux audio et les alertes ne pilotent jamais le volume.

Le mot de passe comporte 12 à 128 caractères. La session dure huit heures. Le cookie du navigateur d’administration est renouvelé pour un an à chaque connexion. Une déconnexion conserve ce navigateur autorisé. L’effacement des cookies impose la récupération physique. Le PC de régie, lui, se reconnecte indépendamment du navigateur. Les certificats d’appairage sont émis pour dix ans. Avant leur expiration, prévois une nouvelle configuration des deux côtés.

## Reprendre la main localement

**Mot de passe oublié ou navigateur perdu sur l’image dédiée** · mets le Pi hors tension avant de retirer la carte. Depuis un ordinateur, dépose à la racine de la partition de démarrage FAT de la microSD un fichier vide nommé `DJLINK-RESET-ADMIN.TXT`. Éjecte la carte, réinsère-la et redémarre avec l’écran ou la clé préparée. Le Pi consomme le marqueur avant de réinitialiser l’administration. Cette action efface le mot de passe, l’autorisation du navigateur, le PC appairé et la sélection des entrées. L’identité du Pi est conservée. Reprends le premier accès avec le nouveau code. Cette procédure suppose une carte inscriptible et une identité intacte.

**Pour changer uniquement de PC** · utilise la révocation dans la gestion web. La récupération physique complète est inutile si le navigateur autorisé reste disponible.

## Installer sur un Pi existant

Sur Raspberry Pi OS Lite ARM64 à jour avec accès administrateur et Internet pour les paquets, récupère les sources de la même version et place le JAR vérifié dans `target/djlink-1.1.0.jar`. Depuis la racine du dépôt, lance les commandes suivantes.

```sh
sudo bash pi/install.sh
sudo systemctl status djlink-pi.service
sudo cat /var/lib/djlink/first-access.txt
```

Le script installe les dépendances, active Avahi et redémarre le service DJ Link. Il conserve le nom d’hôte et le profil réseau existants. Utilise le nom local de cette machine au lieu de `djlink-pi.local` et compare l’empreinte. Le fichier du premier accès n’existe plus après activation. Pour choisir une autre carte Ethernet, ajoute `Environment=DJLINK_ETHERNET=eth1` sous `[Service]` via `sudo systemctl edit djlink-pi.service`, puis redémarre le service.

La console, l’export USB et le marqueur de carte SD sont réservés à l’image dédiée. Pour effectuer sur une installation existante la même réinitialisation complète, avec les mêmes pertes de réglages, utilise la console administrateur du système.

```sh
sudo systemctl stop djlink-pi.service
sudo -u djlink /usr/bin/python3 -B /opt/djlink/pi/server.py --reset-admin
sudo systemctl start djlink-pi.service
sudo cat /var/lib/djlink/first-access.txt
```

## Construction et vérification

Le job ARM64 de GitHub Actions part de [Raspberry Pi OS Lite 64 bits du 24 décembre 2026](https://downloads.raspberrypi.com/raspios_lite_arm64/images/raspios_lite_arm64-2026-12-24/). L’empreinte SHA-256 de l’image de base est fixée dans [le script de construction](../pi/image/build.sh). Les paquets additionnels proviennent des dépôts de la distribution au moment de la construction. Le job prépare un fichier image, contrôle les services et le runtime ARM64 et fournit son empreinte. Les tests de premier accès peuvent aussi être lancés avec `python3 pi/image/test_claim.py` sur Linux avec `mtools` et `dosfstools`. Ils utilisent un petit volume FAT temporaire. Ces contrôles ne démarrent pas un Raspberry Pi physique.
