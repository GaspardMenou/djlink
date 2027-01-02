# Suivre les commandes MIDI de la Xone:96

Sur la Xone:96, active le bouton **MIDI 1** ou **MIDI 2** de la prise USB utilisée. Conserve le **canal MIDI 16** sur le mixeur. Ce canal est modifiable sur la console et le choix reste mémorisé après extinction. Le décodeur de DJ Link écoute uniquement le canal 16.

Sélectionne la Xone comme [entrée MIDI locale ou sur la passerelle](entrees-midi-et-pi.md). Dans la carte **Xone:96** de la régie, ouvre **Boutons et sélecteurs MIDI**. L’affichage est commun aux sources locales et distantes. La bêta 7 doit tourner des deux côtés pour disposer de toutes les commandes. Une passerelle bêta 5 transmet uniquement les faders.

| Observation | Lecture |
| --- | --- |
| Faders 1 à 4, crossfader | Dernière position de 0 à 127. La valeur zéro correspond à une position réellement reçue. |
| Entrées 1 à 4 et A/B | Dernière position reçue du sélecteur. Une nouvelle position remplace l’ancienne sur cette voie uniquement. |
| CUE 1 à 4 et A à D | Dernier état MIDI reçu par touche. |
| Filtres 1 et 2 | Boutons HPF, BPF, LPF et activation de chaque filtre. |
| Autres | Activation C et D, MUTE et sélection du casque 2. |

Un tiret indique un état inconnu. À l’ouverture du port, des touches peuvent rester inconnues jusqu’à leur prochaine utilisation. Après une coupure, les états reçus avant perte de la liaison ne constituent plus une observation valide. Une pression et un relâchement entre deux rafraîchissements peuvent apparaître directement comme un état OFF.

Ces commandes sont en lecture seule. La position d’un fader ou l’état d’un CUE ne permettent pas de connaître le niveau audio de la voie. Aucun de ces messages ne change la référence lumière, ne pilote le master audio ou ne déclenche une cue de spectacle.

## Vérification hors spectacle

Sur une régie isolée, sorties et diffusion coupées, compare les gestes aux [affectations MIDI Allen & Heath](https://support.allen-heath.com/hc/en-gb/articles/43084536824849-Xone-96-MIDI-Implementation). Teste séparément le passage de USB 1 à LINE sur une voie, la sélection MIC ou RTN sur A et B, les CUE et les deux filtres. Débranche ensuite la liaison technique et vérifie que les états distants disparaissent. Consigne les observations dans la [fiche de banc](banc-regie.md).

La bêta 7 est vérifiée avec des messages synthétiques. Les comportements des commandes physiques et du pilote USB restent à confirmer en régie.
