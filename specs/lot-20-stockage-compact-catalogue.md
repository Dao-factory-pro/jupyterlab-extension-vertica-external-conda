# Lot 20 — Stockage compact du cache du catalogue

- **Statut** : terminé (code livré ; gain réel à mesurer, B42)
- **MVP** : non
- **Dépend de** : lots 2, 3, 16 (cache du catalogue, menu « État du catalogue »)
- **Règles transverses applicables** : RT-03

## Objectif

Le cache du catalogue d'un utilisateur pèse ≈ 300 Mo pour ≈ 1 million de colonnes. Il faut le réduire **sans multiplier les requêtes
SQL** (les lire schéma par schéma est trop long) : une seule requête reste, la lecture et le stockage sont réorganisés côté Python.

## Périmètre

### Inclus
- Colonnes stockées par table sous forme **colonnaire** (noms, types, nullabilités, positions) avec **chaînes partagées** (un type ou un
  nom répété n'existe qu'une fois en mémoire).
- Lecture de la requête unique **au fil de l'eau** : par paquets de 20 000 lignes, sans garder la liste complète ni ses copies (pic de
  chargement supprimé).

### Exclus
- Charger moins de schémas (option 3, mise de côté par l'utilisateur) ; une requête par schéma (trop long, option 2 écartée).
- Changement de l'API HTTP : les réponses sont identiques.

## Exigences

- **EXG-L20-01** — Les colonnes d'une table se reconstruisent à l'identique (nom, type, nullabilité, position), dans l'ordre des positions.
- **EXG-L20-02** — Une chaîne répétée (nom de colonne, type, schéma, table) n'est conservée qu'une fois en mémoire.
- **EXG-L20-03** — Le stockage pèse au moins 3 fois moins que des dictionnaires par colonne (≈ 12 fois sur un catalogue réel mesuré).
- **EXG-L20-04** — L'exécuteur sait remettre les lignes par paquets à un consommateur, en respectant le plafond de lignes, sans les garder.
- **EXG-L20-05** — Le catalogue charge ses colonnes avec **une seule requête SQL** lue par paquets ; effectifs, lecture d'une table et
  recherche de colonnes donnent les mêmes réponses qu'avant.

## Contrat

Aucun changement d'API. Code : `colstore.py` (`ColumnBuilder`, `count`, `unpack`), `execution.py` (`consumer`, `STREAM_BATCH_ROWS`),
`catalog.py` (`_fetch_columns`).

## Critères d'acceptation

- **CA-L20-01** — Reconstruction identique, positions irrégulières et limite (EXG-L20-01).
- **CA-L20-02** — Chaîne répétée partagée (EXG-L20-02).
- **CA-L20-03** — Au moins 3 fois moins de mémoire, même contenu (EXG-L20-03).
- **CA-L20-04** — Lecture par paquets, plafond respecté, erreur du consommateur devenue erreur interne (EXG-L20-04).
- **CA-L20-05** — Le catalogue charge, compte, lit et recherche ses colonnes avec une seule requête (EXG-L20-05).

## Tests attendus

`jupyterlab_vertica_explorer/tests/test_colonnes_compactes.py` ; les tests existants du catalogue (`test_catalog*.py`) restent verts.
