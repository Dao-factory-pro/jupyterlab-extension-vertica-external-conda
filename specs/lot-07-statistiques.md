# Lot 7 — Statistiques de base

- **Statut** : code livré ; validé sur Vertica réel 25.4.0 (CA-L7-01 à 04, 08 à 11, 13, 14 réussis, `RESULTATS-TI.md` n° 2) ; reste à consigner les durées de CA-L7-14 (`pytest -s`) et le spike Q-15/Q-16 (`tools/explore_stats.py`)
- **MVP** : non (juste après le MVP)
- **Dépend de** : lot 6
- **Règles transverses applicables** : RT-01, RT-02, RT-05, RT-07, RT-08, RT-12, RT-15, RT-17

## Objectif

L'utilisateur obtient, pour une table ou une vue, des statistiques par colonne
calculées sur un échantillon de taille réglable, ou sur la table complète après
confirmation explicite.

## Périmètre

### Inclus
- Route `POST /stats`, action « Statistiques », résultat dans l'**onglet de l'objet partagé avec l'aperçu** (bascule, EXG-L7-11).
- Mise en évidence des éléments clés (EXG-L7-12).
- Mode échantillon (défaut) et mode complet (confirmation).
- Métriques par famille de types.
- Annulation, timeout.

### Exclus
- Histogrammes, corrélations, profils avancés, export.
- Stockage des résultats.
- Statistiques d'une requête SQL libre : lot 8 (`POST /sql/stats`, EXG-L8-07), qui réutilise ce calcul.

## Exigences

- **EXG-L7-01** — `POST /stats` calcule, en un seul parcours de l'objet, les métriques de toutes les colonnes demandées (toutes par défaut) et les renvoie avec la méthode et la taille effective de l'échantillon.
- **EXG-L7-02** — Métriques communes : nombre de valeurs non nulles, nombre de nulles, taux de nulles, nombre de valeurs distinctes.
- **EXG-L7-03** — Numériques : minimum, maximum, moyenne, écart-type. Texte : longueur minimale et maximale, minimum et maximum alphabétiques. Dates et heures : minimum et maximum. Booléens : nombre de vrai et de faux. Les types non gérés (binaire, géométrie, etc.) ne reçoivent que les métriques communes qui s'y appliquent. Une moyenne ou un écart-type **non définis** (par exemple une seule valeur non nulle : Vertica renvoie `NaN`) sont renvoyés `null` et affichés « — ».
- **EXG-L7-04** — Mode `sample` : taille `sampleRows` par défaut `statsSampleRows` (**10 000**, D-49), plafonnée à `statsMaxSampleRows` (au-delà : `LIMIT_EXCEEDED`). La méthode d'échantillonnage retenue après le spike (Q-15) est indiquée dans la réponse.
- **EXG-L7-05** — Mode `full` : exige `confirm: true` dans la requête ; l'interface affiche d'abord une confirmation avec le nombre de lignes de la table (`SELECT COUNT(*)`, lu automatiquement à l'ouverture de la confirmation ; D-93), s'il est disponible ; sans confirmation, le serveur refuse (`INVALID_REQUEST`).
- **EXG-L7-06** — Les deux modes sont soumis au timeout `queryTimeoutSeconds` (valeur propre aux statistiques réglable dans la requête, plafonnée côté serveur) et sont annulables (RT-08).
- **EXG-L7-07** — Si l'échantillon est plus grand que la table, les résultats sont exacts et la réponse l'indique (`exact: true`).
- **EXG-L7-08** — Le SQL est construit côté serveur, identifiants revalidés et quotés ; aucune valeur de colonne n'est interpolée.
- **EXG-L7-09** — L'onglet affiche un tableau colonnes × métriques, la taille et la méthode d'échantillon, la durée, un bandeau « Statistiques estimées sur un échantillon » en mode échantillon ; il permet de changer la taille et de passer en mode complet.
- **EXG-L7-10** — Les tables très larges sont découpées en plusieurs requêtes (au plus 50 colonnes par requête) pour éviter les requêtes démesurées ; l'ensemble reste annulable et borné par un seul timeout global.
- **EXG-L7-11** — Les statistiques s'affichent dans le **même onglet** que l'aperçu de l'objet (bascule « Aperçu | Statistiques », voir EXG-L6-12) ; le premier passage aux statistiques lance le calcul sur échantillon, les suivants affichent le résultat conservé.
- **EXG-L7-12** — **Mise en évidence** des éléments clés, uniquement avec les variables de thème de JupyterLab (jamais de couleur codée en dur) et sans que la couleur soit la seule information (infobulle et libellé) : taux de nulles (aucune nulle = neutre/vert ; > 0 = info ; ≥ 5 % = avertissement ; 100 % = erreur) avec une barre proportionnelle ; colonne **unique** (valeurs distinctes = valeurs non nulles, ≥ 2) en accent « clé potentielle » ; colonne **constante** (une seule valeur distincte parmi ≥ 2 valeurs) en avertissement ; colonne **entièrement nulle** en erreur ; pastille de type par famille (numérique, texte, date/heure, booléen, autre). Une légende explique les couleurs.

## Contrat

```
POST /stats
{"connection": "C", "schema": "public", "object": "clients",
 "columns": [], "mode": "sample", "sampleRows": 10000, "confirm": false,
 "timeoutSeconds": 120, "executionId": "st…"}          # les 2 derniers champs sont optionnels
→ 200 {"executionId": "…", "mode": "sample", "method": "limit",
       "sampleRows": 10000, "requestedSampleRows": 10000, "queries": 1,
       "exact": false, "elapsedMs": 830,
       "columns": [
         {"name": "age", "type": "int", "nonNull": 99120, "nulls": 880,
          "nullRate": 0.0088, "distinct": 97, "min": "18", "max": "99",
          "avg": "41.7", "stddev": "12.3"},
         ...]}
```

Les valeurs min/max/avg/stddev sont renvoyées en chaîne (RT-12).

Précisions (D-30, D-31) :
- `sampleRows` = lignes **effectivement lues** ; `requestedSampleRows` = taille demandée (`null` en mode
  complet) ; `exact` vaut vrai en mode complet, ou quand l'échantillon couvre toute la table ;
  `queries` = nombre de requêtes (groupes de 50 colonnes au plus).
- `method` : `limit` (les n premières lignes) ou `full`.
- Les clés propres à une famille de types sont absentes pour les autres (`minLength`, `maxLength` pour
  le texte ; `trues`, `falses` pour les booléens) ; `distinct` vaut `null` pour les types non gérés.
- `GET /stats/estimate?connection=C&schema=S&object=O` → `{"estimatedRows": 1234567}` ou `null` si
  le comptage est indisponible (`SELECT COUNT(*)`, exact ; utilisé par la confirmation du mode complet).
- `POST /executions/{id}/cancel` arrête toutes les requêtes du calcul, y compris celles à venir.

## Critères d'acceptation

- **CA-L7-01** — Sur la table de la fixture (valeurs connues), les métriques communes sont exactes en mode `sample` avec une taille supérieure à la table, `exact: true` (EXG-L7-01, 02, 07).
- **CA-L7-02** — Les métriques spécifiques à chaque famille de types sont exactes sur la fixture (EXG-L7-03).
- **CA-L7-03** — Une colonne de type non géré ne renvoie que ses métriques communes, sans erreur (EXG-L7-03).
- **CA-L7-04** — Sur une table de plus de `sampleRows` lignes, la réponse indique `exact: false`, `sampleRows` correct et la méthode utilisée ; le nombre de lignes lues ne dépasse pas `sampleRows` (EXG-L7-04).
- **CA-L7-05** — `sampleRows` au-dessus de `statsMaxSampleRows` est refusé sans requête émise (EXG-L7-04).
- **CA-L7-06** — `mode: full` sans `confirm: true` est refusé ; avec confirmation, le résultat porte `exact: true` (EXG-L7-05).
- **CA-L7-07** — Dans l'interface, le passage en mode complet affiche d'abord une confirmation ; « Annuler » dans la confirmation n'émet aucune requête (EXG-L7-05, 09).
- **CA-L7-08** — Avec un timeout très court et une grosse table, la réponse est `TIMEOUT`, la requête est arrêtée côté Vertica et la session reste utilisable (EXG-L7-06).
- **CA-L7-09** — Annuler pendant le calcul arrête la requête côté Vertica ; l'onglet affiche « Annulé » (EXG-L7-06).
- **CA-L7-10** — Une table vide renvoie des compteurs à zéro et des min/max nuls, sans erreur de division (EXG-L7-01).
- **CA-L7-11** — Les noms difficiles de la fixture (espace, guillemet, mot réservé) donnent des statistiques correctes ; le SQL émis ne contient aucune valeur interpolée (EXG-L7-08).
- **CA-L7-12** — Le bandeau « estimées » est visible en mode échantillon et absent en mode complet (EXG-L7-09).
- **CA-L7-13** — Une table de 200 colonnes est traitée en 4 requêtes de 50 colonnes au plus, avec un seul timeout global et une annulation qui les arrête toutes (EXG-L7-10).
- **CA-L7-14** — Sur Vertica réel, le mode `sample` sur la plus grosse table de test répond en un temps inférieur au mode `full`, et la durée de chaque mode est consignée dans `decisions.md` (EXG-L7-04).
- **CA-L7-15** — Depuis les statistiques, la bascule « Aperçu » affiche l'aperçu dans le même onglet, sans onglet supplémentaire (EXG-L7-11).
- **CA-L7-16** — Test unitaire de la classification : taux 0 → neutre, 2 % → info, 5 % → avertissement, 100 % → erreur ; unique, constante, entièrement nulle et familles de types sont détectées ; table vide sans erreur (EXG-L7-12).
- **CA-L7-17** — Le tableau n'utilise aucune couleur codée en dur (test sur la feuille de style) et l'infobulle d'une cellule colorée explique la mise en évidence (EXG-L7-12).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L7-01 à 04, 06, 08, 09, 10, 11, 13, 14 | intégration | oui |
| CA-L7-05, 06 (refus), 11 (SQL) | unitaire / API | non |
| CA-L7-07, 12, 15, 16 | jest + e2e Galata | non |
| CA-L7-17 | unitaire (feuille de style) | non |

## Questions ouvertes liées

Q-14, Q-15, Q-16. Ce lot commence par un spike sur le Vertica réel pour choisir
la méthode d'échantillonnage (candidats : `TABLESAMPLE` s'il est disponible,
sous-requête avec `LIMIT` si l'ordre physique est acceptable, sélection
aléatoire) et pour mesurer son coût ; le choix et les mesures vont dans
`decisions.md`.
