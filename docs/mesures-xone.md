# Xone:96 · Niveaux USB sur le Raspberry Pi

La mesure audio est **facultative et désactivée au premier démarrage**. Le MIDI indique la position d’un fader. Pour connaître le niveau du signal, le Pi lit la carte son USB de la Xone:96. Le calcul se fait sur le Pi. Seules les mesures et les alertes sont partagées. Le module ne sauvegarde aucun enregistrement et n’émet aucun signal audio.

## Activer la mesure hors spectacle

1. Utilise une interface **USB** de la Xone:96 disponible pour le banc. Laisse la diffusion isolée. Vérifie avec le responsable de scène les affectations avant toute modification des sélecteurs. Un changement LINE/PHONO peut aussi affecter une source DVS.
2. Sur le Pi, ouvre la page de gestion authentifiée, actualise les entrées, choisis explicitement le périphérique audio Xone:96 et enregistre. Tu peux conserver la mesure désactivée tout en utilisant les commandes MIDI.
3. Pour observer le mix stéréo, vérifie que le sélecteur USB 11/12 est sur **MST**. En position SEND 2, la même paire mesure le départ auxiliaire. DJ Link ne détecte pas la position du sélecteur.
4. Le seuil d’alerte de crête est réglable de −60 à 0 dBFS, avec −3 dBFS par défaut. Une alerte signale un dépassement ou une égalité avec le seuil. Remets le sélecteur audio de la page sur la valeur vide pour arrêter la capture.

## Ce que les indicateurs mesurent

| Affichage | Canaux USB | Point de mesure |
| --- | --- | --- |
| Entrées 1, 2, 3 et 4 | 1/2, 3/4, 5/6 et 7/8 | Prises LINE ou PHONO suivant les sélecteurs arrière. Signal direct, en amont du traitement de voie. |
| Mix | 11/12 | MST avant réglage de sortie et insert, ou SEND 2 selon le sélecteur. |

Les canaux 9/10 du départ SEND 1 sont ignorés. Une voie peut donc présenter un signal même avec le fader fermé. Un morceau lu depuis un retour USB peut être audible sans signal sur l’entrée analogique correspondante. **Impossible d’en déduire à lui seul quel deck est entendu en façade.** Voir le [routage des cartes USB d’Allen & Heath](https://support.allen-heath.com/hc/en-gb/articles/24741954249233-Xone-96-Dual-Sound-Card-Routing).

Chaque bloc de 100 ms fournit des niveaux efficaces (RMS) gauche et droit, leur moyenne en puissance et la crête d’échantillon la plus haute des deux côtés sur une seconde. L’échelle numérique commence à −96 dBFS. Une sinusoïde à pleine échelle donne environ −3 dBFS RMS. Les basses, médiums et aigus sont des estimations par filtres du premier ordre à 250 Hz et 4 kHz, indépendantes de la position des boutons d’égalisation de la Xone.

**Le seuil ne limite pas le son.** Il ne mesure ni les dB SPL dans la salle ni les crêtes entre échantillons. Aucune commande ne modifie les gains, le master ou les sorties. Le [guide constructeur](https://support.allen-heath.com/hc/en-gb/articles/43053562464017-Xone-96-User-Guide) indique que l’insert MST1 accepte un limiteur externe et ne traite pas les micros A/B. Pour protéger la diffusion, faire valider le traitement de chaque trajet réel par le responsable son.

## Diagnostic et reprise

Le service requiert Raspberry Pi OS ARM64, Python 3, `alsa-utils` et les droits de lecture des périphériques audio. Il demande à ALSA douze canaux entrelacés à 48 kHz en `S32_LE` sur l’interface matérielle sélectionnée. Le [constructeur documente les formats de la carte](https://www.allen-heath.com/content/uploads/2023/06/X96_SRN_4670_2.pdf). La disponibilité de ce mode sous Linux dépend du pilote et reste à vérifier sur la table réelle.

- **Aucune entrée proposée** · vérifier l’USB et la présence de la carte de capture. Le filtre retient les noms USB Xone:96. Avec un autre nom, le module reste inactif.
- **Hors ligne** · vérifier l’accès du service à la carte, le format et une éventuelle occupation par un autre logiciel. Après interruption, les valeurs expirent au bout d’une seconde au plus. Une nouvelle tentative vise la même entrée toutes les deux secondes.
- **Carte renumérotée** · la sélection mémorisée combine contrôleur, chemin USB, identifiants du modèle, numéro de série si exposé et port PCM. Un déplacement vers un autre port requiert une nouvelle sélection. Deux exemplaires identiques dépourvus de numéro de série et branchés successivement au même port peuvent être indiscernables. Désactiver la mesure avant de remplacer la carte.

## Vérifier

Depuis les sources, `python3 pi/test_meters.py` teste le calcul, les seuils et les pertes sur données synthétiques sans ouvrir de périphérique. Sur [banc isolé](banc-regie.md), vérifier ensuite chaque côté d’une paire avec un signal de référence autorisé, la position MST/SEND 2, le seuil, la perte USB, le retour sur le même port et la charge du Pi sur une heure. Cette validation physique reste à faire.
