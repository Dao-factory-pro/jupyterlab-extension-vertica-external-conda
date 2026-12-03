# Exploration du catalogue Vertica (spike Q-12)

**État : validé en grande partie sur Vertica 25.4.0** (section « Résultats observés » ; restent ouverts : commentaires, nullabilité des
vues, tables temporaires et externes). Conformément à `AGENTS.md`, si Vertica contredit cette page, on corrige la page, puis le code
(`catalog.py`). Ce que l'extension fait de ces lectures : [le cache du catalogue](cache-catalogue.md).

## Vues utilisées par `catalog.py`

Chaque vue est lue **en entier une fois** (puis par schéma pour l'actualisation d'un schéma, avec le nom du schéma en paramètre lié).
La fiche d'objet est la seule lecture ponctuelle (`tables` : `is_temp_table`, `create_time` ; `views` : `create_time`).

| Vue | Colonnes utilisées | Usage |
|---|---|---|
| `v_catalog.schemata` | `schema_name`, `is_system_schema` | liste des schémas, masquage des schémas système |
| `v_catalog.tables` | `table_schema`, `table_name` (+ `is_temp_table`, `create_time` pour la fiche) | tables d'un schéma |
| `v_catalog.views` | `table_schema`, `table_name` (+ `create_time` pour la fiche) | vues d'un schéma |
| `v_catalog.columns` | `table_schema`, `table_name`, `column_name`, `data_type`, `is_nullable`, `ordinal_position` | colonnes d'une table |
| `v_catalog.view_columns` | `table_schema`, `table_name`, `column_name`, `data_type`, `ordinal_position` | colonnes d'une vue |

Hypothèses de comportement à vérifier :

1. `data_type` contient déjà la longueur ou la précision (`varchar(80)`, `numeric(18,3)`).
2. `v_catalog.view_columns` n'a pas de colonne de nullabilité : l'API renvoie `nullable: true`
   pour les vues (valeur prudente).
3. `v_catalog.tables` n'inclut pas les tables des schémas système ; les tables temporaires,
   externes et les projections ne sont pas garanties (hors périmètre du lot).
4. `comment` vaut toujours `null` : les commentaires (`v_catalog.comments`) ne sont pas lus
   tant que le spike ne les a pas confirmés.
5. La recherche par sous-chaîne est **littérale** (`%`, `_`, `\` sans signification particulière) : depuis le cache, elle est faite en
   Python (comparaison insensible à la casse), et non plus par `POSITION(LOWER(?) IN LOWER(name))` ; pas de `LIKE`.
6. Les paramètres liés `%s` (interpolation côté client de `vertica_python`) acceptent les chaînes utilisées par les lectures d'un schéma
   et par la fiche d'objet.

## Comment faire le spike

```bash
python tools/explore_catalog.py NOM_DE_LA_CONNEXION > exploration.md
```

Le script est en lecture seule (SELECT sur `v_catalog`). Colle le résultat dans la section
ci-dessous, puis corrige les hypothèses fausses.

## Résultats observés

Validé sur **Vertica 25.4.0** (image officielle, clé Community) le 2026-11-26 par les tests d'intégration
(`RESULTATS-TI.md` du dépôt d'intégration) :

- `v_catalog.schemata` (`schema_name`, `is_system_schema`), `tables`, `views`, `columns`
  (`column_name`, `data_type`, `is_nullable`, `ordinal_position`) et `view_columns` existent avec les
  colonnes supposées : schémas, objets avec `kind`, pagination (plus de 200 objets), colonnes d'une table
  et d'une vue, table de 250 colonnes (CA-L2-01 à 03, 05 à 07).
- `data_type` contient déjà la longueur ou la précision (`varchar(80)`, `numeric(18,3)`) : hypothèse 1 confirmée.
- Noms difficiles (espace, majuscules, guillemet, mot réservé, accent) listés avec leur nom exact (CA-L2-12) ;
  `q="100%"` est traité littéralement (CA-L2-13) : hypothèse 5 confirmée.
- Le SQL généré par le lot 5 s'exécute sur toutes les tables de la fixture (CA-L5-12).
- CA-L2-04 (filtre `q` insensible à la casse) : le code est conforme ; l'attendu du test était faux
  (voir D-33).

Non vérifié : hypothèse 2 (nullabilité des vues), 3 (tables temporaires/externes), 4 (commentaires).

## Décisions de conception (lot 2)

- `includeSystem` (paramètre de requête, défaut `false`) transmet le réglage
  `hideSystemSchemas` au serveur pour `/schemas` et `/search` (le contrat d'origine ne le prévoyait pas).
- Plafond serveur de page : 1000 (`MAX_PAGE_SIZE`), défaut 200. Le réglage `pageSize`
  est appliqué par le frontend qui envoie `limit` ; le serveur impose seulement un maximum absolu.
