# Lot 21 — Colonnes chargées par schéma, voyant et périmètre conservé

- **Statut** : terminé (code livré ; à valider sur le Vertica réel, B44)
- **MVP** : non
- **Dépend de** : lots 2, 3, 19, 20 (cache du catalogue, menu « État du catalogue », stockage compact)
- **Règles transverses applicables** : RT-03, RT-16

## Objectif

Le catalogue réel est trop gros pour charger les colonnes de tous les schémas. Les colonnes ne sont plus lues que pour les schémas
**ouverts**. Une actualisation relit les objets et les colonnes **du même périmètre** de schémas. Le menu « État du catalogue »
liste les schémas dont les colonnes sont chargées, et l'arbre les signale par un voyant.

## Périmètre

### Inclus
- Plus de chargement des colonnes de tout le catalogue (ni au démarrage, ni en arrière-plan).
- Ouvrir un schéma (lister ses objets) lance côté serveur la lecture des colonnes de ce schéma, sans faire attendre la liste des objets.
- Actualisation complète (bouton ⟳) et expiration (24 h) : objets relus, colonnes relues pour les seuls schémas qui étaient chargés.
- `columnsSchemas` dans le statut ; ligne « Schémas aux colonnes chargées » dans le menu ; voyant dans l'arbre.
- La recherche de colonnes « dans tous les schémas » porte sur les schémas **chargés**.

### Exclus
- Décharger les colonnes d'un schéma, plafond de schémas chargés.

## Exigences

- **EXG-L21-01** — Aucune lecture de colonnes pour l'ensemble du catalogue ; sans ouverture de schéma, aucune colonne n'est chargée et le statut est « à jour ».
- **EXG-L21-02** — Lister les objets d'un schéma lance en arrière-plan la lecture de ses colonnes (une seule fois par schéma) ; le statut reste « colonnes en cours de chargement » jusqu'à sa fin.
- **EXG-L21-03** — La recherche de colonnes sans schéma ne cherche que dans les schémas dont les colonnes sont chargées ; avec un schéma, elle le charge d'abord.
- **EXG-L21-04** — L'actualisation complète et l'expiration relisent les objets puis les colonnes des seuls schémas qui étaient chargés ; un schéma disparu est ignoré, un échec de lecture d'un schéma n'est pas une erreur du catalogue (le schéma se rechargera à la demande).
- **EXG-L21-05** — Le statut donne `columnsSchemas` (liste triée) et le menu « État du catalogue » l'affiche (« aucun » si vide).
- **EXG-L21-06** — Dans l'arbre, un voyant discret suit chaque schéma dont les colonnes sont dans le cache (info-bulle et libellé accessible, FR/EN) ; il apparaît après l'ouverture du schéma.
- **EXG-L21-07** — Pendant l'actualisation d'un schéma (clic droit « Actualiser ce schéma »), une **petite icône d'attente tournante** remplace le voyant du cache sur la ligne du schéma (info-bulle et libellé accessible « Actualisation du schéma en cours », FR/EN) ; le voyant revient à la fin, ou si l'actualisation échoue (D-104).

## Contrat

`GET /connections/{nom}/catalog` → ajoute `columnsSchemas: string[]`. `GET …/columns/search` sans `schema` ne parcourt que les schémas
chargés. Code : `catalog.py` (`_prefetch_schema_columns`, `_restore_columns`, `_loaded_columns_ready`), `src/tree/model.ts`
(`columnsCached`), `src/tree/TreeView.tsx`, `src/catalog-details.ts`.

## Critères d'acceptation

- **CA-L21-01** — Sans ouvrir de schéma : aucune colonne chargée, statut prêt (EXG-L21-01).
- **CA-L21-02** — Ouvrir un schéma charge ses colonnes une seule fois, en arrière-plan (EXG-L21-02).
- **CA-L21-03** — La recherche globale ne porte que sur les schémas chargés (EXG-L21-03).
- **CA-L21-04** — Actualisation et expiration gardent le même périmètre ; schéma disparu ignoré (EXG-L21-04).
- **CA-L21-05** — Le voyant suit la liste du statut et se met à jour à l'ouverture d'un schéma (EXG-L21-06).
- **CA-L21-06** — Le menu liste les schémas chargés, ou « aucun » (EXG-L21-05).
- **CA-L21-07** — Pendant `refreshSchema`, le schéma figure dans `refreshingSchemas` (l'icône remplace le voyant) ; il en sort à la fin et en cas d'erreur (EXG-L21-07).

## Tests attendus

`jupyterlab_vertica_explorer/tests/test_catalog.py` (CA-L21-01 à 04), `src/__tests__/tree-model.spec.ts` (CA-L21-05),
`src/__tests__/catalog-details.spec.ts` (CA-L21-06).
