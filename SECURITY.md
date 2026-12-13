# Sécurité de DJ Link

## Signaler une vulnérabilité

Ne publie pas de description technique sensible, de preuve de concept ou de capture réseau dans une issue, une pull request ou une discussion publique.

Si le bouton **Report a vulnerability** apparaît dans l’onglet [Security](https://github.com/GaspardMenou/djlink/security), utilise-le pour transmettre un rapport privé. Si ce canal est indisponible, [demande un contact privé](https://github.com/GaspardMenou/djlink/issues/new?title=Demande%20de%20contact%20priv%C3%A9&body=Je%20souhaite%20obtenir%20un%20canal%20priv%C3%A9%20pour%20un%20signalement.) sans décrire la faille ni joindre de fichier. Attends de disposer d’un canal privé avant de donner les détails.

Dans le rapport privé, indique la version ou le commit concerné, le système, les conditions nécessaires, l’impact observé et les étapes minimales pour reproduire le problème avec des données fictives. Omet les secrets, les informations sur les artistes et les données de réseau inutiles au diagnostic.

Pour un problème ordinaire de connexion, de rendu ou de tempo, consulte [SUPPORT.md](SUPPORT.md).

## Utiliser l’application en régie

- DJ Link écoute en HTTP sur le port TCP 8080 de toutes les interfaces IPv4. Les appareils autorisés à joindre ce port peuvent consulter le monitoring sans authentification, y compris les informations sur les morceaux et les decks. Utilise un réseau local de confiance. Évite l’exposition sur Internet ou sur le Wi-Fi public du lieu.
- Le serveur réserve les demandes de changement des sorties et de capture au poste local. Sur ce poste, utilise `http://localhost:8080/` ou `http://127.0.0.1:8080/`.
- Les captures et exports peuvent conserver des identifiants de morceaux et des informations sur la régie. Examine tout extrait avant de le partager. Garde les fichiers bruts hors du dépôt.
- Télécharge les archives depuis les [releases du projet](https://github.com/GaspardMenou/djlink/releases). Compare leur empreinte SHA-256 avec le fichier associé. La version Mac 1.1.0 bêta 4 n’est pas notarisée par Apple.

## Versions

Précise si le problème est reproductible sur la dernière préversion publiée. Un signalement concernant une version plus ancienne reste utile, surtout s’il contient une régression identifiable.
