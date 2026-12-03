# Le cache du catalogue

Cette page explique **ce que l'extension garde en mémoire du catalogue Vertica, quand elle le lit, et comment on l'actualise**.
Décisions : D-69 (cache) et D-70 (colonnes par schéma, actualisation d'un schéma). Code : `jupyterlab_vertica_explorer/catalog.py`.

## Pourquoi un cache

Sur un gros catalogue (≈ 100 000 colonnes chez l'utilisateur), interroger `v_catalog` à chaque ouverture de niveau, à chaque
recherche et à chaque suggestion de l'éditeur est trop lent. Le catalogue est donc lu **une fois**, puis servi **partout** : arbre,
recherche, éditeur SQL, auto-complétion, génération de `SELECT`, aperçu, statistiques.

## Ce qui est gardé, et où

![Vie du cache du catalogue : absent, objets en cours, objets prêts, colonnes en cours, prêt](schemas/cache-cycle.svg)

- **Où** : dans la mémoire du **serveur JupyterLab**, une entrée par **connexion** (son nom dans le fichier de connexions). Rien n'est
  écrit sur disque.
- **Quoi** : les schémas (avec leur indicateur « système »), les tables et vues de chaque schéma, et les colonnes de chaque table et
  vue (nom, type, nullabilité, position). Sources : `v_catalog.schemata`, `tables`, `views`, `columns`, `view_columns`.
- **Jamais dans le cache** : les projections (`v_monitor`) et la fiche d'objet (type, table temporaire, date de création), qui restent
  des requêtes directes sur un seul objet. L'estimation de taille n'est faite que sur demande (P-15).
- Les schémas **système** sont chargés mais masqués par défaut (réglage `hideSystemSchemas`).

## Quand le cache se remplit

| Moment | Ce qui se passe |
|---|---|
| Démarrage du serveur | le cache est **vide** |
| Premier besoin d'une connexion (ouvrir l'arbre, chercher, compléter…) | lecture des **schémas, tables et vues** ; l'appelant attend |
| En même temps | lecture des **colonnes de tout le catalogue**, **en arrière-plan** (l'appelant n'attend pas) |
| Besoin des colonnes d'un schéma avant la fin | lecture des colonnes **de ce schéma seulement**, tout de suite |
| 24 heures après la lecture | l'entrée est **périmée** ; au prochain accès, tout est relu |
| Erreur de lecture des objets | l'entrée est jetée ; le prochain appel **réessaie** |

La vérification des 24 heures se fait **au moment de l'accès** : il n'y a pas de minuterie.

## Ce que chaque action attend

![Tableau : ce que chaque action attend du cache](schemas/cache-besoins.svg)

Le point important : **une action qui ne concerne qu'un schéma n'attend pas, logiquement, les colonnes des autres schémas** ; seule la
recherche de colonnes dans **tous** les schémas attend le chargement complet (P-19). En pratique, toutes les lectures passent par le
même verrou de connexion : voir les limites ci-dessous.

## Comment on l'actualise

| Geste | Route | Effet |
|---|---|---|
| Bouton **⟳** de l'en-tête (ou « Actualiser » du menu ⋯) | `POST /connections/<nom>/catalog/refresh` | l'entrée est jetée puis relue en entier |
| Clic droit sur un schéma → **« Actualiser ce schéma »** | `POST /connections/<nom>/schemas/<schéma>/catalog/refresh` | la liste des schémas, puis les tables, vues et colonnes de ce schéma sont relues ; le reste ne bouge pas |
| Expiration (24 h) | aucune | relecture au prochain accès |

Côté navigateur, après ⟳ ou « Actualiser ce schéma » : un compteur de « génération du catalogue » (`catalog-generation.ts`) est
incrémenté, ce qui **vide les caches de l'auto-complétion**, puis l'arbre relit le niveau concerné.

Si le schéma demandé n'existe pas (ou plus), la route répond `OBJECT_NOT_FOUND` (404). Si l'entrée n'existe pas encore, les objets
sont d'abord chargés.

## Savoir où en est le cache

`GET /connections/<nom>/catalog` renvoie l'état **sans rien charger** :

```json
{ "status": "ready", "loadedAt": 1700000000.0, "expiresAt": 1700086400.0,
  "counts": { "schemas": 12, "objects": 4200, "columns": 98000 } }
```

`status` vaut `absent`, `loading` (objets en cours), `objects` (objets prêts, colonnes en cours), `ready` ou `error`.
Le panneau affiche cet état sous la connexion et le relit toutes les 2 secondes tant qu'un chargement est en cours.

## Délais et plafonds

| Constante | Valeur | Rôle |
|---|---|---|
| `CATALOG_TTL_SECONDS` | 24 h | durée de vie d'une entrée |
| `CATALOG_LOAD_TIMEOUT_SECONDS` | 600 s | délai de chaque lecture du catalogue (P-18) |
| `CATALOG_TIMEOUT_SECONDS` | 60 s | requêtes ponctuelles du catalogue (fiche d'objet) |
| `MAX_CATALOG_ROWS` | 2 000 000 | lignes maximum d'une lecture du catalogue (au-dessus de 1 000 000) |
| `MAX_SCHEMA_OBJECTS` (navigateur) | 20 000 | objets chargés d'un schéma par l'arbre |
| `MAX_PAGE_SIZE` | 1000 | éléments maximum d'une page de l'arbre (RT-09) |

## Limites connues

- **Données périmées** : un objet créé ou modifié dans Vertica n'apparaît qu'après une actualisation, ou au bout de 24 heures.
- **Deux voies par connexion** (RT-06, D-73) : le catalogue a **son propre verrou et sa propre session** (en lecture seule), distincts
  de ceux des requêtes de l'utilisateur (aperçu, statistiques, éditeur SQL). Un chargement du catalogue **ne retarde donc plus** vos
  requêtes, et inversement. Si la session du catalogue ne peut pas s'ouvrir (limite de sessions du serveur, authentification par mot de
  passe), le catalogue se **replie** sur la voie utilisateur, avec l'ancien comportement (une requête à la fois).
  - Reste vrai **à l'intérieur** de la voie du catalogue : la lecture des colonnes **d'un schéma** attend la fin de la lecture globale
    des colonnes si celle-ci est déjà en cours (Q-28).
  - Une connexion ouvre donc **une session de plus** côté Vertica.
- **Plafond silencieux** : au-delà de 2 000 000 lignes pour une lecture (par exemple plus de 2 millions de colonnes), le résultat est
  **tronqué sans message** (Q-28). Dans l'arbre, un schéma se charge jusqu'à 20 000 objets (`MAX_SCHEMA_OBJECTS`).
- **Pas de persistance** : un redémarrage du serveur vide le cache ; le premier accès paie le chargement.
- **Non mesuré** : la durée réelle de chargement et la mémoire utilisée pour ≈ 100 000 colonnes n'ont pas été mesurées sur le Vertica de
  l'utilisateur (validations B25 et B26 de [A-TESTER](A-TESTER.md)).

## Tests

`jupyterlab_vertica_explorer/tests/test_catalog.py` simule Vertica et vérifie : chargement unique, accès concurrents, durée de vie de
24 h, actualisation complète et par schéma, colonnes d'un schéma sans attendre les autres, reprise après erreur, absence de
projections dans les requêtes. Côté navigateur : `src/__tests__/catalog-cache.spec.ts` et `tree-model.spec.ts`.

Voir aussi : [synthèse](synthese.md) · [architecture](01-architecture.md) · [ce que Vertica renvoie](exploration-catalogue.md).
