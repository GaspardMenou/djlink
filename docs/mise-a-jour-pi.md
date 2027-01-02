# Mettre à jour la passerelle DJ Link sans réécrire la carte

La branche `v2` propose un mécanisme expérimental pour la passerelle **Java et Python** de Raspberry Pi OS ARM64. Le paquet remplace l’application, son interface d’administration et le JAR. Le système, le noyau, les services système, la clé de confiance et le simulateur Node de la régie V2 ont leur propre cycle de mise à jour.

## Utilisation hors spectacle

1. Obtenir un fichier `.djlink` signé pour ce parc. Déconnecter la régie et arrêter les sorties avant la maintenance. Garder l’alimentation et le câble Ethernet branchés.
2. Sur le navigateur administrateur déjà autorisé, ouvrir [la gestion HTTPS du Pi](https://djlink-pi.local:8444), se connecter et descendre jusqu’à **Mise à jour de la passerelle**. L’affichage Wi-Fi en lecture seule de la V2 sur le PC ne permet aucune installation.
3. Choisir le fichier, confirmer l’interruption, puis cliquer sur **Vérifier et installer**. L’appareil refuse un paquet non reconnu ou une version ancienne. Le serveur contrôle les droits et la connexion de la régie au début et juste avant la bascule.
4. Attendre la relance, cliquer sur **Réessayer**, puis se reconnecter. Comparer la version active avec celle attendue. Si la liaison a coupé pendant le transfert, contrôler cette version avant toute nouvelle tentative. Vérifier ensuite l’association du PC et les entrées hors spectacle.

L’installateur conserve les fichiers d’identité, les réglages et l’association dans `/var/lib/djlink`. Il conserve aussi le programme de premier accès de l’image. Une mise à jour compatible doit pouvoir lire les données existantes sans migration irréversible. L’installation nécessite de l’espace pour la nouvelle version et sa sauvegarde.

## Préparation unique

La bêta 7 publiée ne contient ni le formulaire ni le service. Une carte dédiée déjà en circulation demande une intervention initiale hors ligne ou une nouvelle image préparée. Il n’existe pas de mise à niveau distante depuis cette ancienne page. Préserver la carte d’origine. Une nouvelle image vierge demande un nouvel appairage.

Le responsable des versions doit disposer d’une clé de signature Ed25519 dédiée et conserver la clé privée hors du dépôt, de l’image et du Pi. Fournir uniquement sa clé **publique** PEM au constructeur de l’image. Aucune clé de production ni mise à jour pré-signée n’est fournie dans cette branche. Sans clé, le constructeur conserve le comportement initial et le panneau reste masqué.

Sur la machine Linux ARM64 de construction, après compilation du JAR et vérification de la clé publique, utiliser le processus habituel de création d’image avec cette option.

```sh
DJLINK_UPDATE_PUBLIC_KEY=/chemin/de/confiance/update.pub bash pi/image/build.sh
```

Pour une installation Raspberry Pi OS administrable, avec la nouvelle passerelle de cette branche déjà installée, la préparation est possible sans toucher au système de fichiers de démarrage.

```sh
sudo bash pi/update/install.sh /chemin/de/confiance/update.pub
```

Le script installe un service de récupération et un écouteur Unix local. Seul le service de gestion HTTPS existant est accessible sur le réseau. Aucun accès SSH supplémentaire n’est ouvert. La clé publique est installée dans `/etc/djlink/update.pub`. Son remplacement exige une opération d’administration distincte.

## Produire une mise à jour

Sur le poste de publication de confiance, vérifier le code et son JAR, puis signer avec Python et `cryptography`. Le nombre entier est un numéro de publication strictement croissant pour toute la gamme compatible. La commande de signature attend une clé privée PEM accessible dans l’environnement de signature isolé. Le fichier de sortie doit être nouveau.

```sh
./check.sh
python3 pi/update/update.py sign 2027010201 /chemin/hors-depot/signature.pem target/passerelle-2027010201.djlink
```

Le gestionnaire vérifie la signature de l’ensemble du paquet avant de lire l’archive, puis sa cible, son numéro et la liste fermée de fichiers. Le paquet est limité à 64 Mio. Les fichiers sont préparés à côté de l’application et échangés avec `renameat2` sous Linux. Le nouveau processus doit signaler le démarrage de ses services HTTPS et de découverte. Deux contrôles consécutifs du même processus confirment la bascule. En cas d’échec, l’ancienne application revient et le service est relancé. Si le Pi perd son alimentation pendant la bascule, le service de récupération restaure la version non remplacée ou la précédente au prochain démarrage. La vérification ne mesure pas la qualité du flux audio ni la reconnexion physique.

Le contre-rejeu repose sur le numéro installé. Le format vise une distribution manuelle sur un parc dont la clé est administrée séparément. La rotation, la révocation en ligne et la détection des mises à jour retenues, décrites dans le [modèle de sécurité TUF](https://theupdateframework.io/docs/security/), ne sont pas incluses.

## Qualification

Les tests de `pi/update/test_update.py` utilisent des clés éphémères, des répertoires temporaires et une commande de service simulée. Sous Linux, ils exécutent le véritable échange de répertoires. Les tests de `pi/test_service.py` couvrent aussi le dépôt HTTPS authentifié sur la boucle locale.

Avant distribution sur un parc, valider une image avec clé d’essai, deux mises à jour successives, la reconnexion du PC et la persistance des réglages. Essayer un paquet altéré, un numéro précédent et une application qui échoue au démarrage. Sur un banc dédié et une carte sacrifiable, vérifier la récupération après coupure aux différentes étapes. Aucun essai logiciel ne remplace ces mesures.
