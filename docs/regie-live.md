# Régie LIVE · suivre plusieurs tempos

Ouvre **Régie** pour comparer les lecteurs et les machines pendant le set. Clique sur **Démarrer** pour lancer le chronomètre de cette page. Il continue quand la vue est fermée et repart de zéro si tu recharges la page. Le master DJ indique qui donne le tempo aux lecteurs. La référence lumière indique quelle source pilote les sorties de DJ Link. Les faders Xone montrent des positions de commande. Aucun de ces indices ne garantit ce qu’entend le public.

## Essayer sans matériel

Lance `python3 scripts/build-demo.py --regie` puis ouvre `target/DJ-Link-Regie.html`. Le fichier contient l’interface et ses données fictives. Il fonctionne hors ligne, sans envoyer de MIDI ni d’OSC. Dans le simulateur classique, choisis **Hybride** puis ouvre la régie. Pour examiner un instant précis, ferme la vue, mets le simulateur en pause, déplace le curseur et rouvre la vue.

| Instant de la boucle | Ce que tu peux vérifier avec la machine comme référence |
| --- | --- |
| 0 à 6,25 s | Les CDJ jouent à 150 BPM. La machine donne 148 BPM, mais son transport est inconnu. |
| 6,25 s | Le Start donne une origine de pulsation. Le pattern A1 est en cours. |
| 7,5 à 9,5 s | A2 est annoncé, puis annulé. A1 reste en cours. |
| 12,5 s | Le tempo passe à 132 BPM et les estimations changent. |
| 13 à 14,58 s environ | B1 est annoncé pour la mesure 6. À son premier temps, B1 démarre avec une boucle de quatre temps. |
| 17,5 puis 20 s | Stop suspend la référence. Continue reprend la même session. |
| 22,5 puis 35 s | La réception s’interrompt. La clock revient dans une autre session, sans transport connu. La sélection précédente reste suspendue. |

La simulation fournit une grille et des annonces de patterns fictives en plus de la clock. Les entrées MIDI Clock et Link actuelles ne fournissent ni nom de clip ni prochain lancement. L’interface retire une annonce dès qu’elle est annulée, que le pattern change, que la lecture s’arrête ou que le signal disparaît.

## Lire les écarts et les estimations

- L’écart de tempo vaut le BPM de la ligne moins celui de la référence. Un écart positif indique une source plus rapide.
- L’écart de phase suit le chemin le plus court sur une pulsation. Deux sources à 95 % et 5 % de leur cycle sont séparées d’un dixième de temps. La latence réseau et le délai d’affichage limitent la précision. DJ Link conserve les horloges indépendantes.
- La prochaine pulsation est estimée à partir du tempo et de la phase récents. L’estimation est recalculée à chaque observation. Sans lecture confirmée ni phase exploitable, aucun compte à rebours ne fait foi.
- Sur une piste rekordbox analysée, DJ Link utilise la [position dans la mesure](https://deepsymmetry.org/beatlink/apidocs/org/deepsymmetry/beatlink/Beat.html#getBeatWithinBar()) et le [numéro de temps](https://deepsymmetry.org/beatlink/apidocs/org/deepsymmetry/beatlink/CdjStatus.html#getBeatNumber()). Le compteur suppose une grille de quatre temps dont le premier temps numéroté ouvre la première mesure. Si les compteurs divergent, si la grille manque ou si une boucle est active, les limites de mesure et de phrase restent inconnues.
- Les groupes de **4, 8 ou 16 mesures** partent de cette origine. Ils indiquent une limite mathématique de la grille. Ils ne prédisent ni un drop, ni un changement de clip, ni une action de l’artiste. L’heure locale et la durée du set sont indépendantes de la position musicale.

## Choisir une référence en direct

Pour les essais, laisse les sorties désactivées et le DMX déconnecté. Depuis [le poste de régie](http://localhost:8080), configure les [entrées MIDI](entrees-midi-et-pi.md) ou [Link](ableton-link.md). Un autre navigateur sur le réseau peut observer les sources. Seul le poste local peut modifier le routage.

Une sélection explicite désigne une source **et sa session**. Le verrouillage empêche un transfert involontaire. Déverrouille d’abord, puis confirme le changement. Une perte de source ne transfère jamais la référence à un autre lecteur. Le retour à la sélection habituelle des decks est volontaire. Le master PRO DJ LINK reste indépendant.

Une clock sans transport confirmé peut renseigner le tempo. Elle ne suffit pas à autoriser la sortie. Un fader, une association de voie et un nombre de participants Link ne déclenchent aucun transfert. Les sorties restent désactivées au démarrage. Aucun message n’est envoyé vers les artistes par les entrées de suivi.

Clique sur **Choisir** sur la source souhaitée ou **Fixer la référence** pour garder le lecteur actuellement suivi. Vérifie les sorties indiquées avant de confirmer. **Verrouiller** fixe également la session en cours. **Réglage deck** rétablit le choix du panneau **Régie lumière**, master automatique ou deck fixe. L’association manuelle des voies Xone reste locale à la page.

Un transfert effectif entre sources peut provoquer un saut de phase. Si la clock MIDI tourne, le moteur l’arrête et la redémarre sur la nouvelle source valide. Les taps externes nécessitent un franchissement de pulsation observé avec une phase fiable. Sans numéro de temps dans la mesure, aucune adresse OSC `/djlink/beat` n’est émise pour ces sources. Le deck OSC vaut alors zéro, le tempo et l’état de lecture restent disponibles. La précision de bout en bout doit être mesurée sur le récepteur physique.

## Contrat local

`GET /api/state` expose la référence résolue dans `referenceId`. L’objet `lightReference` contient `id`, `sessionId`, `locked`, `revision` et `active`. Ce dernier indique que le tempo est exploitable, même quand les sorties sont désactivées. Une sélection suspendue garde son identité et donne `outputBpm: null`.

`POST /api/reference` utilise les protections locales de `/api/settings`. Envoie uniquement les quatre premiers champs, avec la révision lue et l’identité de session à sélectionner. Une source en direct doit être en lecture avec un tempo valide pour être sélectionnée. Pour déverrouiller, conserve les deux identifiants et passe `locked` à `false`. Pour revenir au réglage deck, envoie ensuite deux chaînes vides et `locked` à `false`, avec la nouvelle révision. Le serveur renvoie l’état complet en cas de succès. Une erreur 409 impose de relire l’état et de vérifier à nouveau le choix. Tant qu’une référence explicite est choisie, `/api/settings` ignore toute modification de deck et reste disponible pour désactiver les sorties.
