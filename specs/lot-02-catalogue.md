# Lot 2 — Catalogue (backend)

- **Statut** : terminé ; ajouts EXG-L2-09 à 11 livrés (recherche de colonnes, alias réservés, fiche d'objet) ; CA-L2-15 et 19 validés sur Vertica réel 25.4 (rapport TI n°4), CA-L2-16 corrigé (attendu du test, C6) à rejouer ; cache du catalogue et actualisation par schéma (D-69, D-70) : voir `docs/cache-catalogue.md`
- **Validation réelle** : CA-L2-01 à 07, 09, 12 et 13 réussis sur Vertica 25.4.0 (CE) le 2026-11-26 (exécution n° 2 de `RESULTATS-TI.md`, extension `57f9dc1`). Restent ouverts, hors critères : `comment`, nullabilité des vues, tables temporaires/externes (voir `docs/exploration-catalogue.md`)
- **MVP** : oui
- **Dépend de** : lot 1
- **Règles transverses applicables** : RT-02, RT-05, RT-09, RT-10

## Objectif

Le backend expose schémas, tables, vues et colonnes, avec pagination et recherche,
à partir du catalogue Vertica et selon les droits de l'utilisateur connecté.

## Périmètre

### Inclus
- Liste des schémas, des objets d'un schéma (tables, vues), des colonnes d'un objet.
- Recherche d'objets par nom sur tous les schémas.
- Fonction `quote_ident` et son jeu de tests (module `sqlgen.py`).
- Spike : documenter dans `docs/exploration-catalogue.md` les colonnes exactes des vues du catalogue utilisées, avec les requêtes et résultats observés (Q-12).

### Exclus
- Interface (lot 3).
- Génération de `SELECT` (lot 5).
- Tables externes, projections, droits, contraintes : non garantis.

## Exigences

- **EXG-L2-01** — `GET /schemas` renvoie les schémas visibles de l'utilisateur, triés ; les schémas système sont exclus sauf si `includeSystem` est demandé (le client ne le demande plus depuis le lot 25, D-120).
- **EXG-L2-12** — **Droits sur les schémas** (E-06, D-115) : chaque schéma de `GET /schemas` porte `access` : `write` (droit `CREATE`), `read` (`USAGE` seul) ou `none`, calculé **dans la requête de chargement des schémas existante** (aucune requête de catalogue supplémentaire) à partir de `v_catalog.grants` (`object_type = 'SCHEMA'`) et des rôles de `v_catalog.users.all_roles`. Le propriétaire du schéma et le superutilisateur ont tous les droits. `PUBLIC` compte. Les droits par table ne sont pas lus. **Correction (D-116)** : la première version appelait `HAS_SCHEMA_PRIVILEGE`, qui n'existe pas dans Vertica 25.4 (erreur 3457 « Function HAS_SCHEMA_PRIVILEGE(varchar, varchar, unknown) does not exist » observée sur le Vertica réel) ; `HAS_ROLE` est refusé sur une colonne (erreur 6809).
- **EXG-L2-02** — `GET /schemas/{schema}/objects` renvoie les tables et vues du schéma avec `name`, `kind` (`table` ou `view`), `comment` éventuel ; filtres `kind` et `q` (sous-chaîne insensible à la casse) ; pagination `offset`/`limit` plafonnée à `pageSize`, avec `hasMore`.
- **EXG-L2-03** — `GET /schemas/{schema}/objects/{name}/columns` renvoie, dans l'ordre de position, `name`, `type` (type Vertica lisible, avec longueur ou précision), `nullable`, `position`, pour une table comme pour une vue.
- **EXG-L2-04** — `GET /search?q=` renvoie au plus `limit` objets (`schema`, `name`, `kind`) dont le nom contient `q` ; `q` doit faire au moins 2 caractères.
- **EXG-L2-05** — Les noms de schéma et d'objet reçus sont passés en paramètres liés ; un objet absent donne `OBJECT_NOT_FOUND`.
- **EXG-L2-06** — `quote_ident` suit RT-10 et passe les cas limites : guillemet interne, espace, majuscules, accents, mot réservé, nom vide (refusé), caractère nul (refusé).
- **EXG-L2-07** — Les requêtes du catalogue sont exécutées par le moteur du lot 1 (timeout, limite) et ne scannent jamais de table utilisateur.
- **EXG-L2-08** — Les caractères spéciaux dans `q` (`%`, `_`, `\`) sont traités littéralement.
- **EXG-L2-09** — `GET /columns/search?q=` renvoie au plus `limit` colonnes (`schema`, `object`, `kind`, `column`, `type`, `position`) dont le nom contient `q` (insensible à la casse, littéral), pour les tables **et** les vues ; paramètre optionnel `schema` pour restreindre à un schéma ; `q` doit faire au moins 2 caractères ; schémas système exclus sauf `includeSystem`.
- **EXG-L2-10** — Toutes les requêtes du catalogue sont valides sur un Vertica réel : aucun alias ou identifiant n'est un mot réservé (la recherche globale utilisait l'alias `schema`, refusé par Vertica).
- **EXG-L2-11** — `GET /objects/info?connection=&schema=&object=` renvoie `{kind, temporary, createdAt}` : `kind` vaut `table` ou `view`, `temporary` est vrai pour une table temporaire globale (`v_catalog.tables.is_temp_table`), `createdAt` est la date de création ISO 8601 (`create_time`) ou `null`. Objet inconnu : `OBJECT_NOT_FOUND`. Paramètre manquant : `INVALID_REQUEST`.

## Contrat

```
GET /schemas?connection=C[&includeSystem=true]
  → 200 {"schemas": [{"name": "public"}, ...]}

GET /schemas/{schema}/objects?connection=C&kind=all&q=&offset=0&limit=200
  → 200 {"items": [{"name": "clients", "kind": "table", "comment": null}, ...],
         "offset": 0, "limit": 200, "hasMore": false}

GET /schemas/{schema}/objects/{name}/columns?connection=C
  → 200 {"columns": [{"name": "id", "type": "int", "nullable": false, "position": 1}, ...]}

GET /columns/search?connection=C&q=nom&limit=200[&schema=public][&includeSystem=true]
  → 200 {"items": [{"schema": "public", "object": "clients", "kind": "table",
                    "column": "nom", "type": "varchar(80)", "position": 2}, ...]}

GET /objects/info?connection=C&schema=public&object=clients
  → 200 {"kind": "table", "temporary": false, "createdAt": "2026-03-04T05:06:07+00:00"}

GET /search?connection=C&q=cli&limit=100[&includeSystem=true]
  → 200 {"items": [{"schema": "public", "name": "clients", "kind": "table"}, ...]}
```

Les noms dans les chemins sont encodés en URL.

## Critères d'acceptation

- **CA-L2-01** — Sur Vertica réel, `/schemas` contient le schéma de test et exclut `v_catalog` par défaut, l'inclut avec `includeSystem` (EXG-L2-01).
- **CA-L2-02** — Les tables et vues du schéma de test sont listées avec le bon `kind` (EXG-L2-02).
- **CA-L2-03** — Dans un schéma de plus de `pageSize` objets, trois appels successifs récupèrent tous les objets sans doublon ni oubli, `hasMore` valant vrai puis faux (EXG-L2-02).
- **CA-L2-04** — Le filtre `q` retourne les objets dont le nom contient la sous-chaîne, sans tenir compte de la casse (EXG-L2-02).
- **CA-L2-05** — Les colonnes de la table aux types variés ont le bon nom, le bon type lisible, la bonne nullabilité et l'ordre attendu (EXG-L2-03).
- **CA-L2-06** — Les colonnes d'une vue sont renvoyées comme celles d'une table (EXG-L2-03).
- **CA-L2-07** — Une table de plus de 200 colonnes est renvoyée entièrement (EXG-L2-03).
- **CA-L2-08** — `search?q=a` (1 caractère) renvoie `INVALID_REQUEST` ; `search?q=cli` renvoie au plus `limit` résultats (EXG-L2-04).
- **CA-L2-09** — Un schéma ou un objet inexistant renvoie 404 `OBJECT_NOT_FOUND` (EXG-L2-05).
- **CA-L2-10** — Un nom contenant une apostrophe ou un point-virgule ne casse pas la requête et n'injecte rien (EXG-L2-05).
- **CA-L2-11** — Jeu de tests unitaires de `quote_ident` : `a"b` → `"a""b"` ; `Mon Schéma` → `"Mon Schéma"` ; chaîne vide et caractère nul → erreur (EXG-L2-06).
- **CA-L2-12** — Sur Vertica réel, les noms difficiles de la fixture (espace, majuscules, guillemet, mot réservé, accent) sont listés avec leur nom exact (EXG-L2-06).
- **CA-L2-13** — `q="100%"` ne renvoie que les noms contenant littéralement `100%` (EXG-L2-08).
- **CA-L2-14** — Le SQL émis par ce lot ne référence que des vues de `v_catalog` : test d'analyse sur les requêtes générées (EXG-L2-07).
- **CA-L2-15** — Sur Vertica réel, `search?q=…` s'exécute sans erreur et renvoie les tables et vues de la fixture dont le nom contient `q` ; les schémas système sont exclus par défaut (EXG-L2-04, EXG-L2-10).
- **CA-L2-16** — `GET /columns/search` : une colonne de table et une colonne de vue sont trouvées par sous-chaîne insensible à la casse ; `schema=` restreint le résultat ; `q` d'un seul caractère renvoie `INVALID_REQUEST` ; `q="100%"` est littéral ; le plafond `limit` est respecté (EXG-L2-09).
- **CA-L2-17** — Aucune requête du catalogue (y compris celles-ci) n'utilise un mot réservé de Vertica comme alias : test d'analyse unitaire de `ALL_QUERIES` (EXG-L2-10).
- **CA-L2-20** — `access` vaut `write`, `read` ou `none` selon `CREATE` et `USAGE` ; le chargement des schémas reste **une seule** requête, qui lit `v_catalog.grants` et n'appelle pas `HAS_SCHEMA_PRIVILEGE` (EXG-L2-12, D-116).
- **CA-L2-18** — `/objects/info` : table, table temporaire et vue sont correctement typées ; la date de création est renvoyée en ISO 8601 (ou `null`) ; objet inconnu → 404 ; paramètre manquant → 400 ; la requête n'utilise que des vues de `v_catalog` (EXG-L2-11).
- **CA-L2-19** — Sur Vertica réel, `object_info` d'une table et d'une vue de la fixture renvoie leur type et une date de création non nulle (EXG-L2-11).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L2-01 à 07, 09, 12, 13, 15, 16, 19 | intégration | oui |
| CA-L2-08, 10, 11, 14, 16 (limites), 17, 18, 20 | unitaire / API | non |

## Questions ouvertes liées

Q-03, Q-12. La forme exacte des vues du catalogue est à confirmer par le spike
avant d'écrire les requêtes.
