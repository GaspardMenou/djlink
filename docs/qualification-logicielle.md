# Lot 6 · Mesures logicielles isolées

Ces essais mesurent le moteur Java sur l’hôte qui exécute la commande. Ils utilisent des datagrammes synthétiques en mémoire, une sortie MIDI simulée et, pour la passerelle, des sockets locaux. Ils ne lancent ni découverte de lecteurs, ni serveur HTTP, ni port MIDI physique. La [fiche de banc](banc-regie.md) reste à remplir séparément pour les appareils et la console.

## Reproduire un essai

Depuis la racine du dépôt sous macOS ou Linux avec un JDK 17+ natif et Python 3, choisir un dossier neuf. Les CSV existants sont protégés contre l’écrasement.

```sh
set -eu
./check.sh
out=$(mktemp -d target/timing.XXXXXX)
cp_test=target/checks:target/djlink-1.1.0.jar
java -ea -Djava.awt.headless=true -cp "$cp_test" local.djlink.StageCheck > "$out/loopback.log"
for profile in 1 2 6 hybrid; do
  java -ea -Djava.awt.headless=true -Xmx256m -cp "$cp_test" local.djlink.Qualification \
    "$profile" 60 "$out/$profile.csv" > "$out/$profile.json"
  python3 scripts/mesure-reception.py --horloge-commune "$out/$profile.csv" > "$out/$profile.txt"
done
printf '%s\n' "$out"
```

La durée de chaque profil va de 2 à 3 600 secondes réelles. Pour l’endurance, lancer une seule fois le profil `hybrid` pendant 3 600 s. Dans GitHub Actions, le lancement manuel de **macOS and Linux apps** mesure les quatre profils durant 15 s chacun sur Linux ARM64. Cocher `endurance` porte le dernier profil à une heure. Télécharger l’artefact `synthetic-timing-linux-arm64` sous 14 jours. Un nouveau lancement sur la même branche annule le précédent.

Relever commit, OS, CPU, JDK, charge concurrente et mode d’alimentation. Ne pas mettre en veille. Refaire l’essai sur chaque cible. Un runner Linux ARM64 ne qualifie pas le Raspberry Pi.

## Lire les résultats

- **Charge**. Un, deux ou six lecteurs simulés à 120 BPM. Le premier est master. Le profil hybride ajoute une entrée MIDI à 24 impulsions par temps et un fader Xone simulé. Le banc vise six statuts par lecteur et par seconde, 20 sérialisations d’état par seconde et une sérialisation par seconde de chaque wave synthétique en cache. Aucun téléchargement réseau. Les compteurs documentent la charge effectivement réalisée.
- **Temps du moteur**. Même horloge monotone pour les entrées et sorties. `injectionLatenessMs` mesure le retard du générateur sur sa grille. `beatDecodeMs` couvre la construction du Beat master à partir du datagramme préparé. `beatToNoteOnMs` va du même instant jusqu’au callback MIDI en mémoire, décodage inclus. `stateToJsonMs` mesure séparément la construction et la sérialisation de l’état sans transport ni navigateur. Les durées ne s’additionnent pas.
- **Sorties**. `absoluteClockIntervalErrorMs` est l’écart absolu entre deux ticks émis et la période cible de 20,833 ms. Vérifier `clockTicks` contre 48 par seconde en tenant compte des bords de fenêtre. La clock fonctionne sur son propre thread. `clockStops` compte les arrêts pendant la fenêtre. La fermeture du banc est exclue.
- **Manquants**. Distinguer les beats non injectés par le générateur (`skippedInjections`) des taps manquants ou inattendus après injection. Aucun rattrapage en rafale. Un tap manquant, supplémentaire, un démarrage multiple ou un arrêt de la clock fait échouer la commande. Une charge incomplète doit être signalée même si la commande passe. Le CSV ne contient que les beats master injectés, horodatés à la microseconde. En cas de tap inattendu, l’appariement est ambigu et aucun CSV n’est produit.
- **Statistiques**. Le JSON donne effectif, médiane, p95 et p99 au rang supérieur et maximum en ms. Le [calcul CSV](mesure-reception.md) ajoute la dérive du délai beat → Note On et la gigue résiduelle. `cpuCoresMean` est le temps CPU du processus divisé par la durée réelle si disponible. `peakSampledHeapBytes` est le maximum du tas Java échantillonné environ une fois par seconde. La mémoire totale du processus et les pics entre relevés restent inconnus.
- **Passerelle**. Les deux séries de 120 échanges TLS mutuels sur 127.0.0.1 mesurent le temps entre envoi de la demande et lecture de la réponse, hors connexion initiale. La deuxième retarde une réponse sur quatre de 25 ms. La variation absolue entre RTT successifs mesure la gigue de ces échanges. Les contrôles de session, d’expiration, d’arrêt et de reprise manuelle utilisent également une horloge simulée pour franchir les limites de validité.

Conserver trois conclusions indépendantes. La parité se vérifie par rejeu des mêmes traces avec les mêmes horodatages. Le timing ci-dessus concerne le logiciel sur l’hôte testé. Pour la précision réelle, inscrire **non testé physiquement** jusqu’à la mesure commune à la source et au récepteur. Ces essais ne mesurent ni la sortie USB, ni le décalage d’un playback grandMA2, ni la précision d’un signal LTC ou MTC.
