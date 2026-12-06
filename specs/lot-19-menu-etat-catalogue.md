# Lot 19 — Menu « État du catalogue » et taille du cache

- **Statut** : terminé (code livré ; à valider à l'écran, B40)
- **MVP** : non
- **Dépend de** : lots 2, 3 (cache du catalogue, P-12)
- **Règles transverses applicables** : RT-03, RT-16

## Objectif

La ligne d'état sous la connexion ne montre plus le nombre d'objets et de colonnes. Ces effectifs, avec la **taille estimée du cache en
ko**, sont dans un menu dédié, « État du catalogue », ouvert à la demande depuis le menu « ⋯ ».

## Périmètre

### Inclus
- Retrait des effectifs (`n objets, n colonnes`) de la ligne d'état (elle garde « Catalogue à jour · chargé à HH:MM:SS »).
- Menu « État du catalogue… » (menu ⋯ du panneau) : statut, date de lecture, date d'expiration, schémas, tables et vues, colonnes, taille estimée en ko.
- `GET /connections/{nom}/catalog?size=true` : ajoute `sizeBytes`.

### Exclus
- Mesure de la mémoire exacte du processus (estimation par `sys.getsizeof`, voir D-88).
- Historique des tailles, alertes de seuil.

## Exigences

- **EXG-L19-01** — La ligne d'état du catalogue n'affiche plus d'effectif (ni objets, ni colonnes).
- **EXG-L19-02** — Le menu « ⋯ » du panneau contient « État du catalogue… » (désactivé sans connexion) ; il ouvre un encadré sous la ligne d'état, fermable par ✕, fermé au changement de connexion.
- **EXG-L19-03** — L'encadré donne : statut, lu à, valable jusqu'à, nombre de schémas, de tables et vues, de colonnes, et la **taille en mémoire estimée en ko** (1 ko = 1024 octets, au moins 1 ko).
- **EXG-L19-04** — La taille est calculée **à la demande** (`?size=true`) et seulement quand le cache existe : le suivi du chargement (ligne d'état) n'en paie pas le coût ; un cache absent n'a ni effectif ni taille.
- **EXG-L19-05** — La taille compte une seule fois chaque objet du cache (schémas, objets, genres, colonnes) ; elle croît avec le nombre de colonnes.
- **EXG-L19-06** — Libellés en français et en anglais (RT-16) ; unité « ko » / « KB ».

## Contrat

`GET /connections/{nom}/catalog[?size=true]` → `{status, loadedAt, expiresAt, counts, sizeBytes?}` ; `sizeBytes` (entier, octets) n'est
présent qu'avec `size=true` et un cache existant. Code : `catalog.py` (`status(with_size=…)`), `memsize.py` (`deep_size`),
`src/catalog-details.ts`, `src/panel.tsx` (`CatalogDetails`), `src/tree/model.ts` (`openCatalogDetails`).

## Critères d'acceptation

- **CA-L19-01** — La taille n'est donnée qu'avec `with_size` et un cache existant (EXG-L19-04).
- **CA-L19-02** — La taille suit le nombre de colonnes et reste d'un ordre de grandeur plausible par colonne (EXG-L19-05).
- **CA-L19-03** — Un objet partagé n'est compté qu'une fois ; une structure circulaire ne boucle pas (EXG-L19-05).
- **CA-L19-04** — L'API ne rend `sizeBytes` qu'avec `size=true` (EXG-L19-04).
- **CA-L19-05** — Taille en ko (1024 octets, au moins 1 ko si non vide) (EXG-L19-03).
- **CA-L19-06** — Les lignes du menu donnent statut, dates, effectifs et taille (EXG-L19-03).
- **CA-L19-07** — Taille « Mesure… » tant qu'elle manque ; cache absent : le statut seul (EXG-L19-03, 04).
- **CA-L19-08** — Le menu s'ouvre en demandant la taille, se ferme, et se ferme au changement de connexion (EXG-L19-02).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L19-01 à 04 | API (`test_catalog_size.py`) | non |
| CA-L19-05 à 07 | jest (`catalog-details.spec.ts`) | non |
| CA-L19-08 | jest (`tree-model.spec.ts`) | non |

## Questions ouvertes liées

Q-28 (taille mesurée sur le Vertica réel : B25, B26, B40). Décision : D-88.

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
