# Mesurer le retard, la gigue et la dérive au récepteur

Le [script Python 3](../scripts/mesure-reception.py) lit un CSV local et affiche un bilan dans le terminal. Il ne lance pas DJ Link, ne lit aucun média et ne communique avec aucun appareil. Les mesures décrivent les repères saisis. Elles ne qualifient ni la régie ni le matériel.

## Préparer une série

1. Choisir un seul trajet et un seul type de repère identifiable, par exemple le même départ repéré à la référence et au récepteur. Relever les deux instants sur **la même ligne de temps**, avec la même origine et la même unité. Utiliser un enregistrement commun ou une seule horloge de mesure continue.
2. Identifier chaque événement manuellement. Inscrire toutes les références attendues, même en cas de perte. Un repère de réception ne doit servir qu’une fois. Si deux attributions sont plausibles, signaler la zone ambiguë dans le compte rendu et isoler les séries exploitables. Ne jamais choisir le voisin temporel le plus proche ni décaler les associations après une perte.
3. Créer un fichier distinct à chaque nouvelle prise, rupture d’horloge, changement de trajet ou de configuration. Garder à part la date, le commit, le matériel, la charge, la méthode de repérage, la résolution temporelle et les événements sans référence identifiable. Pour les essais de régie, voir la [fiche de recette](recette-regie.md).

**Deux journaux de machines indépendantes sont inexploitables ici**, même après soustraction de leurs premiers horodatages. Ne pas mélanger heure civile, temps monotone du moteur, position du morceau et temps relevé au récepteur. L’option `--horloge-commune` confirme la vérification par l’opérateur. Le script contrôle l’unicité de la base déclarée, sans pouvoir vérifier la provenance physique des chiffres.

## Exemple entièrement synthétique

Enregistrer le bloc suivant en UTF-8 dans `exemple.csv`. Ces valeurs inventées servent uniquement à vérifier les calculs.

```csv
base,evenement,reference_ms,receptions_ms
synthetique-A,b1,1000,999
synthetique-A,b2,61000,60997
synthetique-A,b3,91000,
synthetique-A,b4,121000,121002
synthetique-A,b5,151000,151001|151004
synthetique-A,b6,181000,180999
synthetique-A,b7,241000,241003
```

Exécuter la commande depuis la racine du dépôt. La bibliothèque standard de Python 3 suffit.

```sh
python3 scripts/mesure-reception.py --horloge-commune exemple.csv
```

Sur sept références, `b3` est absente et `b5` a été reçue deux fois. Les cinq paires uniques couvrent quatre minutes. Le retard signé médian vaut −1 ms et l’écart absolu médian 2 ms. Le décalage ajusté au début vaut −2 ms et la dérive +1 ms/min, soit +4 ms sur la série. La gigue résiduelle maximale vaut 2 ms.

## Saisie du CSV

Utiliser l’extension `.csv` et conserver exactement l’en-tête, les virgules et une ligne par référence, sans ligne vide ni espace autour des champs.

| Champ | Règle |
| --- | --- |
| `base` | Même valeur partout. Utiliser `synthetique-ID` pour une simulation ou `prise-ID` pour une observation. |
| `evenement` | Identifiant unique de la référence. Comme pour `ID`, de 1 à 64 lettres ASCII ou chiffres, avec point, tiret ou soulignement autorisés après le premier caractère. |
| `reference_ms` | Temps depuis l’origine commune, strictement croissant d’une ligne à l’autre. |
| `receptions_ms` | Temps observé, champ vide si absence confirmée, ou tous les temps séparés par `\|` si plusieurs occurrences correspondent à cette référence. |

Chaque temps s’exprime en millisecondes positives ou nulles, avec un à neuf chiffres avant le point et jusqu’à trois décimales, par exemple `1500.125`. Les réceptions peuvent arriver dans le désordre. L’outil respecte les associations saisies. Une erreur de format interrompt le calcul sans bilan partiel.

## Lire le bilan

- **Effectifs.** Seules les références avec exactement une réception entrent dans les calculs. Une réception triple compte pour une référence à réceptions multiples et deux copies en excès. Une ligne omise reste indétectable. Les absences ne prouvent pas une perte réseau.
- **Retard signé et écart absolu.** Le retard vaut réception moins référence. Une valeur négative indique une avance. L’écart absolu conserve sa taille sans son signe. Les deux séries restent brutes, sans correction du décalage.
- **Décalage fixe et dérive.** Une droite par moindres carrés ajuste les retards signés selon le temps réel écoulé depuis la première référence appariée. Le décalage est son ordonnée initiale. La pente, en ms/min, est positive si le retard augmente. La variation ajustée vaut la pente multipliée par la durée entre première et dernière références appariées. Une rupture ou une valeur atypique peut fausser cette tendance.
- **Gigue.** Pour chaque paire, on mesure la distance absolue entre retard observé et droite ajustée. Cette dispersion peut inclure l’incertitude de pointage. Elle diffère de la gigue des intervalles de paquets affichée par DJ Link. Un retard constant important peut donner une gigue nulle.
- **Distribution.** Le p50 est la médiane, avec moyenne des deux valeurs centrales pour un effectif pair. Les p95 et p99 utilisent le rang supérieur, par exemple `ceil(0.95 × n)` en comptant à partir de 1. Le p95 se confond avec le maximum sous 20 paires et le p99 sous 100. Les millisecondes affichées à trois décimales n’indiquent pas la précision de la prise.

Sans paire, seuls les effectifs sont disponibles. Avec une paire, on observe un écart isolé. Avec deux, la droite passe exactement par les deux points et la gigue reste indéterminée. Au-delà, toujours joindre la durée, les effectifs et les incidents aux chiffres. Une série courte ou lacunaire ne permet pas de prédire une heure de fonctionnement. À 25 images/s, 40 ms correspondent à une image. Aucune comparaison automatique à ce repère ne décide de la mise en service.

Pour vérifier l’exemple et le rejet des entrées invalides, lancer `python3 src/test/mesure-reception-check.py`.
