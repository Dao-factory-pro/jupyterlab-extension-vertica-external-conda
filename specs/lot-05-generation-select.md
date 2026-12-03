# Lot 5 — Génération de SELECT

- **Statut** : terminé
- **Validation réelle** : CA-L5-12 réussi sur Vertica 25.4.0 (CE) le 2026-11-26 (rapport `RESULTATS-TI.md` du dépôt d'intégration)
- **MVP** : oui
- **Dépend de** : lots 2 et 4
- **Règles transverses applicables** : RT-02, RT-10, RT-11, RT-16

## Objectif

Depuis une table ou une vue, l'utilisateur obtient un `SELECT` lisible, avec les
colonnes et une limite, inséré dans sa cellule de notebook.

## Périmètre

### Inclus
- Action « Générer un SELECT » sur table et vue, avec petite boîte de dialogue (colonnes, limite).
- Génération côté backend (`POST /sql/select`), insertion côté frontend.
- Gabarits d'insertion configurables (Q-01).

### Exclus
- Exécution du `SELECT` (c'est l'affaire du notebook de l'utilisateur).
- Filtres, tris, jointures.

## Exigences

- **EXG-L5-01** — `POST /sql/select` renvoie le texte SQL construit à partir de la connexion, du schéma, de l'objet, de la liste de colonnes (vide = toutes) et de la limite.
- **EXG-L5-02** — Les colonnes demandées sont revalidées contre le catalogue ; une colonne inconnue donne `INVALID_REQUEST`.
- **EXG-L5-03** — Tous les identifiants du `SELECT` sont quotés (RT-10), même s'ils sont simples.
- **EXG-L5-04** — Format : une colonne par ligne, indentée de 4 espaces, séparées par des virgules en fin de ligne ; `FROM schéma.objet` ; `LIMIT n`.
- **EXG-L5-05** — La limite par défaut vaut `selectDefaultLimit` ; elle doit être un entier ≥ 1 ; « Sans limite » est une case à cocher explicite, désactivée par défaut, qui supprime la ligne `LIMIT`.
- **EXG-L5-06** — La boîte de dialogue propose la liste des colonnes avec cases à cocher (toutes cochées par défaut), la limite, et les actions « Insérer » et « Copier ».
- **EXG-L5-07** — L'insertion applique le gabarit `selectInsertTemplate` : `raw` (SQL brut), ou un gabarit utilisateur contenant `{sql}`. Dans le **dernier notebook utilisé** (règle de EXG-L4-03), le texte va dans une **nouvelle cellule de code insérée sous la cellule active** (la cellule active existante n'est pas modifiée ; la nouvelle cellule devient active et reçoit le focus) ; dans un éditeur de fichier, il est inséré au curseur ; sans notebook ni éditeur ouvert, il est copié (comme au lot 4). La notification dit où.
- **EXG-L5-08** — Une table très large (≥ 200 colonnes) reste utilisable dans la boîte de dialogue (liste défilante, « Tout cocher/décocher »).
- **EXG-L5-09** — Le SQL généré est identique pour la même entrée (déterministe).

## Contrat

```
POST /sql/select
{"connection": "C", "schema": "public", "object": "clients",
 "columns": ["id", "nom"], "limit": 100}
→ 200 {"sql": "SELECT\n    \"id\",\n    \"nom\"\nFROM \"public\".\"clients\"\nLIMIT 100"}
```

`limit: null` = sans limite. `columns: []` = toutes les colonnes (listées explicitement dans le SQL).

Gabarits : `raw` → `{sql}` ; autres exemples documentés dans le README du lot
(par exemple `%%sql\n{sql}` ou `vp.vDataFrame("""\n{sql}\n""")`) selon Q-01.

## Critères d'acceptation

- **CA-L5-01** — La requête de l'exemple ci-dessus renvoie exactement le SQL indiqué (EXG-L5-01, 03, 04).
- **CA-L5-02** — Avec `columns: []`, toutes les colonnes de la table sont listées explicitement, dans l'ordre de position (EXG-L5-01).
- **CA-L5-03** — Une colonne inexistante renvoie `INVALID_REQUEST` (EXG-L5-02).
- **CA-L5-04** — Une table `Mes Clients` avec une colonne `col"x` produit `"public"."Mes Clients"` et `"col""x"` (EXG-L5-03).
- **CA-L5-05** — `limit` égal à 0, négatif ou non entier renvoie `INVALID_REQUEST` ; `limit: null` supprime la ligne `LIMIT` (EXG-L5-05).
- **CA-L5-06** — Dans la boîte de dialogue, la limite proposée est `selectDefaultLimit` ; « Sans limite » est décoché par défaut (EXG-L5-05, 06).
- **CA-L5-07** — Décocher des colonnes les retire du SQL inséré ; décocher toutes les colonnes désactive « Insérer » (EXG-L5-06).
- **CA-L5-08** — Avec le gabarit `%%sql\n{sql}`, la nouvelle cellule reçoit la ligne de magie puis le SQL ; avec un gabarit sans `{sql}`, la configuration est refusée avec un message (EXG-L5-07).
- **CA-L5-09** — Sans notebook ni éditeur ouvert, le SQL est copié et l'utilisateur est notifié (EXG-L5-07).
- **CA-L5-13** — « Insérer » dans un notebook crée une nouvelle cellule de code sous la cellule active, qui garde son contenu ; la nouvelle cellule est active ; la notification nomme le notebook et la cellule (EXG-L5-07).
- **CA-L5-10** — Sur une table de 250 colonnes, la boîte de dialogue s'ouvre en moins de 2 s, défile et « Tout décocher » fonctionne (EXG-L5-08).
- **CA-L5-11** — Deux appels identiques renvoient le même texte (EXG-L5-09).
- **CA-L5-12** — Sur Vertica réel, le SQL généré pour chaque table de la fixture s'exécute sans erreur de syntaxe (`EXPLAIN` ou `LIMIT 0`) (EXG-L5-01, 03).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L5-01 à 05, 11 | unitaire / API | non |
| CA-L5-12 | intégration | oui |
| CA-L5-06 à 10, 13 | jest + e2e Galata | non |

## Questions ouvertes liées

Q-01.
