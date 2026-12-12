# Lot 13 — Auto-complétion SQL : SELECT * et jointures

- **Statut** : code livré (tranches 1 et 2, alias générés) ; à valider sur des tables réelles
- **MVP** : non
- **Dépend de** : lots 2 et 8 (catalogue, éditeur SQL et auto-complétion)
- **Règles transverses applicables** : RT-03, RT-13, RT-15 ; lecture seule (aucune exécution, aucune route nouvelle)

## Objectif (vue du product owner)

Écrire vite les deux requêtes les plus fréquentes : « tout voir d'une table » et « relier deux tables ». L'analyste tape un nom de
table et obtient la requête complète ; il ajoute une seconde table et obtient la condition de jointure la plus probable, avec la
raison de ce choix. Il garde la main : tout est une **proposition** de la liste d'auto-complétion, jamais une réécriture automatique.

## Histoires utilisateur

1. *En tant qu'analyste, quand je commence une requête par un nom de table, je veux qu'on me propose `SELECT * FROM schéma.table`, pour obtenir un aperçu sans rien d'autre à saisir.*
2. *En tant qu'analyste, quand j'ajoute une seconde table (`JOIN autre_table`), je veux qu'on me propose la condition `ON` sur les colonnes qui se correspondent (même type, nom équivalent ou proche), pour ne pas chercher la clé de jointure à la main.*

## Décisions déjà prises avec l'utilisateur (D-61)

| Sujet | Décision |
|---|---|
| Déclencheur du `SELECT *` | Seulement en **début de requête** (éditeur vide ou après un `;`), quand le texte saisi est un nom de table seul. Rien après `FROM`. |
| Source des jointures | **Heuristique sur les noms et les types** ; pas de clés étrangères Vertica à ce stade. |
| Forme | `INNER JOIN` uniquement (l'utilisateur passe à `LEFT JOIN` à la main). |
| « Proche » | Niveau **raisonnable** : noms identiques, `id` ↔ `<table>_id`, singulier/pluriel. Pas de distance d'écriture. |
| Alias | **Générés** pour la table ajoutée (`JOIN commandes co ON c.id = co.client_id`) ; Q-19 tranchée. |
| Portée | Deux tranches livrées ensemble ; un nom non qualifié est cherché dans **tous les schémas**, chaque proposition portant le schéma où la table a été trouvée (Q-20, D-63) ; clés composées et clés étrangères reportées (Q-21). |

## Périmètre

### Inclus
- Proposition `SELECT * FROM schéma.table` en début de requête (sans `LIMIT`).
- Propositions de condition de jointure après `JOIN <table>` et après `ON`, classées par pertinence, avec la raison affichée et un **alias** pour la table ajoutée.
- Noms de tables et vues du schéma par défaut proposés après `FROM` et `JOIN` (nécessaire pour écrire une jointure au clavier).

### Exclus (v1)
- Clés étrangères et clés primaires déclarées dans Vertica (piste ultérieure, nécessiterait une lecture de `v_catalog`).
- `LEFT / RIGHT / FULL JOIN` proposés d'office ; jointures sur **plusieurs colonnes** (`ON a.k1 = b.k1 AND a.k2 = b.k2`).
- Jointure d'une table avec elle-même ; colonnes de type flottant, binaire ou booléen comme clé.
- Réécriture d'un texte déjà saisi, exécution de la requête, tout accès réseau externe.

## Exigences

### SELECT * (histoire 1)
- **EXG-L13-01** — Quand la requête courante (celle sous le curseur, EXG-L11-08) ne contient, hors espaces et commentaires, qu'**un identifiant** (`clients`, `ventes.cli`, `"Mon Schéma"."Ma Table"`) et pas de mot-clé, l'auto-complétion propose, en plus des noms de tables et vues correspondants, une entrée « requête complète » `SELECT * FROM <schéma>.<table>` par table ou vue dont le nom commence par le texte saisi (casse ignorée).
- **EXG-L13-02** — Un identifiant non qualifié est cherché dans le **schéma par défaut** (réglage existant) **et dans tous les autres schémas** (recherche globale, à partir de 2 caractères) ; un identifiant qualifié (`ventes.cli`) dans ce schéma. Chaque proposition porte le **schéma où la table a été trouvée** (D-63). L'entrée complète remplace **tout le texte saisi**. Identifiants cités selon les règles existantes (`quoteIfNeeded`).
- **EXG-L13-03** — Si le texte saisi est **exactement** le nom d'une table ou vue, l'entrée complète est classée **première** ; sinon elle suit les noms. Au plus 20 entrées complètes ; la requête générée ne contient **jamais** de `LIMIT` (décision D-62).
- **EXG-L13-04** — Aucune entrée complète ailleurs : pas après `SELECT`, `FROM`, `JOIN`, `WHERE`…, pas dans une chaîne ou un commentaire, pas quand la requête contient déjà un mot-clé.

### Jointures (histoire 2)
- **EXG-L13-05** — Quand le curseur suit `JOIN <table>` (avec ou sans alias) et qu'**au moins une autre table** figure déjà dans la requête, la liste propose `ON <condition>` pour les meilleurs couples de colonnes (au plus 5), à l'endroit où l'utilisateur écrirait `ON`. La même liste est proposée après le mot `ON`. Les colonnes des tables viennent des listes déjà utilisées par l'auto-complétion (aucune route nouvelle) ; une table dont les colonnes sont inconnues est ignorée sans erreur.
- **EXG-L13-06** — **Compatibilité des types** : deux colonnes sont candidates si elles sont de la même famille — entier (`INT`, `BIGINT`, `SMALLINT`, `TINYINT`), décimal exact (`NUMERIC`, `DECIMAL`, `NUMBER`) entier et décimal étant compatibles —, texte (`VARCHAR`, `CHAR`, `LONG VARCHAR`), date/heure (`DATE`, `TIMESTAMP`, `TIMESTAMPTZ`, `TIME`), `UUID`. Les flottants (`FLOAT`, `REAL`), booléens, binaires et types complexes ne sont pas candidats.
- **EXG-L13-07** — **Proximité des noms**, du plus au moins fiable (score entre parenthèses) : `id` d'une table ↔ `<table>_id` ou `<table au singulier>_id` de l'autre (95) ; noms identiques hors liste d'exclusion (90) ; mêmes noms au singulier/pluriel près (80) ; `id` ↔ `id` (40, signalé « à vérifier »). Liste d'exclusion par défaut des colonnes génériques qui ne sont jamais des clés : `created_at`, `updated_at`, `modified_at`, `created_by`, `updated_by`, `load_date`, `etl_*`, `name`, `nom`, `label`, `libelle`, `description`, `comment`, `commentaire`, `status`, `statut`.
- **EXG-L13-08** — Chaque proposition affiche en détail le **motif** (« id ↔ client_id », « même nom », « à vérifier ») et les **types**. Tri par score décroissant, puis par ordre d'apparition des tables. Avec plus de deux tables, la nouvelle table est comparée à **chacune** des tables déjà présentes (5 au plus, limite existante) et la table d'origine est nommée dans le détail.
- **EXG-L13-09** — La condition désigne chaque table par son **alias** s'il existe, sinon par son **nom sans schéma** (`clients.id = commandes.client_id`) ; si deux tables de la requête ont le même nom sans schéma et pas d'alias, aucune proposition n'est faite pour cette paire (ambiguïté) ; une jointure d'une table avec elle-même n'est pas proposée.
- **EXG-L13-13** — **Alias générés** : quand le curseur suit `JOIN <table> ` **sans alias**, chaque proposition insère l'alias **et** la condition (`co ON c.id = co.client_id`) ; avec un alias déjà saisi, seulement `ON …`. L'alias est tiré du nom de la table : première lettre (`produits` → `p`), initiales d'un nom composé (`lignes_commande` → `lc`) ; en cas de conflit avec un alias ou un nom de table de la requête, avec le début du nom d'une table **sans alias** de la requête (pour ne pas confondre `c` et `clients`), ou avec un mot réservé, on allonge d'une lettre à la fois (`commandes` → `co` si `c` est pris). Les tables déjà écrites ne sont jamais réécrites.
- **EXG-L13-14** — Après `FROM` ou `JOIN`, un nom non qualifié propose les **tables et vues du schéma par défaut** (et, qualifié, celles du schéma indiqué), comme le fait déjà la saisie d'un schéma suivi d'un point.
- **EXG-L13-15** — Toute table **ajoutée** par l'auto-complétion est écrite **avec le schéma où elle a été trouvée** (`public.clients`, `ventes.clients_vip`, `public."Mes Données"`) ; hors schéma par défaut le libellé de la liste contient le schéma, et deux tables de même nom dans deux schémas sont deux propositions, après `FROM`, après `JOIN` et en début de requête ; un nom déjà précédé d'un schéma saisi (`ventes.cli`) reste le nom seul (D-62).
- **EXG-L13-16** — La **fin de la saisie** (le mot ou la chaîne `schéma.table` sous le curseur) est lue en tenant compte des guillemets : un guillemet **fermant** n'est jamais pris pour une saisie commencée. Avant la correction, `… JOIN "Ventes"."Commandes" ` (guillemet fermant puis espace) était lu comme un identifiant en cours, la table devenait « Ventes » sans schéma et l'auto-complétion répondait « Objet introuvable : <schéma par défaut>.Ventes » (D-89).
- **EXG-L13-17** — Une table **écrite sans schéma** dans la requête (à gauche du `JOIN` ou jointe) est cherchée **dans le schéma par défaut, puis dans les autres schémas** (recherche globale) ; ses colonnes viennent du schéma où elle est trouvée, pas du schéma par défaut.
- **EXG-L13-18** — Vertica ne distingue pas les majuscules des minuscules : un schéma ou une table tapé avec une autre casse que celle du catalogue (`ventes.clients` pour `Ventes.Clients`) retrouve ses colonnes ; le message « Suggestions indisponibles » n'apparaît que si rien n'est trouvé.
- **EXG-L13-19** — **Alias automatique** (D-106) : toute table **ajoutée** par l'auto-complétion (après `FROM` ou `JOIN`, après `schéma.`, ou requête `SELECT * FROM …`) est écrite suivie d'un **alias court** (`public.clients c`). L'alias reprend les initiales d'un nom composé (`clients_actifs` → `ca`, `Mes Données` → `md`), sinon la première lettre, puis des lettres de plus. Il n'est **jamais** le nom ou l'alias d'une table déjà dans la requête, ni un mot réservé, ni le début du nom d'une table sans alias de la requête ; en cas de conflit, une autre lettre, puis un chiffre, est ajoutée. Cet alias est le même que celui des conditions de jointure (EXG-L13-13).
- **EXG-L13-10** — Les propositions n'apparaissent que dans une requête de lecture dont le texte analysé est cohérent ; tout échec (colonnes introuvables, erreur du serveur) est silencieux, comme le reste de l'auto-complétion, et n'empêche pas les autres propositions.

### Transverse
- **EXG-L13-11** — Les libellés (détails, motifs, réglage de la limite) existent en français et en anglais ; l'aide de l'éditeur SQL mentionne les deux fonctions.
- **EXG-L13-12** — Aucun appel supplémentaire au serveur par frappe : les listes de colonnes sont mises en cache comme aujourd'hui ; au plus un appel par table de la requête.

## Exemples de référence (à valider)

Tables : `clients(id INT, nom VARCHAR, pays VARCHAR, created_at TIMESTAMP)`, `commandes(id INT, client_id INT, date_commande DATE, montant NUMERIC, created_at TIMESTAMP)`, `produits(id INT, libelle VARCHAR)`.

| Saisie (curseur en fin) | Proposition attendue |
|---|---|
| `clients` | 1. `SELECT * FROM public.clients` ; 2. `public.clients` (nom de la table, schéma écrit) |
| `cli` | `public.clients` puis `SELECT * FROM public.clients` |
| `SELECT * FROM clients JOIN commandes ` | `co ON clients.id = co.client_id` — « id ↔ client_id » (95) ; `co ON clients.id = co.id` — « à vérifier » (40). **Pas** de `created_at = created_at` (exclu). |
| `SELECT * FROM clients c JOIN commandes ` | `co ON c.id = co.client_id` (alias `co` car `c` est pris) |
| `SELECT * FROM clients c JOIN commandes o ` | `ON c.id = o.client_id` (alias déjà saisi) |
| `SELECT * FROM clients c JOIN commandes o ON ` | `c.id = o.client_id` en premier |
| `… JOIN lignes_commande ` (après `FROM clients c JOIN commandes o ON …`) | `lc ON o.id = lc.commande_id` — « id ↔ commande_id » (95) ; l'autre table d'origine (`c`) n'a pas de couple fiable |
| `… JOIN produits ` (après lignes_commande lc) | `p ON lc.produit_id = p.id` — « produit_id ↔ id » (95) |
| `FROM produits p JOIN categories ` | `c ON p.categorie_id = c.id` |
| `FROM clients c JOIN fournisseurs ` | `f ON c.pays = f.pays` — « même nom » (90) |
| `FROM clients JOIN clients ` | aucune proposition (même table) |
| `FROM cli` (table à compléter) | `public.clients` (nom de table avec son schéma, EXG-L13-14 et 15) |

**Tables inventées pour les exemples et les tests** : `clients(id INT, nom VARCHAR, email VARCHAR, pays VARCHAR, created_at TIMESTAMP)`, `commandes(id INT, client_id INT, date_commande DATE, montant NUMERIC, statut VARCHAR, created_at TIMESTAMP)`, `lignes_commande(id INT, commande_id INT, produit_id INT, quantite INT, prix_unitaire NUMERIC)`, `produits(id INT, categorie_id INT, libelle VARCHAR, prix NUMERIC)`, `categories(id INT, libelle VARCHAR)`, `fournisseurs(id INT, nom VARCHAR, pays VARCHAR)`, `avis(id INT, client_id INT, produit_id INT, note INT, date_avis DATE)`.

## Critères d'acceptation

- **CA-L13-01** — EXG-L13-01 à 04 sur les exemples ci-dessus : déclencheur seulement en début de requête, schéma par défaut ou qualifié, entrée complète première si le nom est exact, ni dans une chaîne ni dans un commentaire, ni après un mot-clé, limite par défaut et « sans limite » (jest).
- **CA-L13-02** — Familles de types : entier ↔ décimal compatibles, texte ↔ entier non, flottant et binaire exclus (jest).
- **CA-L13-03** — Scores : `id` ↔ `client_id` (95), `client_id` = `client_id` (90), `client` ~ `clients` (80), `id` = `id` (40, « à vérifier »), colonnes génériques exclues (jest).
- **CA-L13-04** — Alias et noms de tables dans la condition, ambiguïté refusée, plus de deux tables, table sans colonnes connues ignorée, tri stable (jest).
- **CA-L13-08** — Alias générés : initiales, allongement en cas de conflit (`co`), mots réservés évités, alias déjà saisi conservé, insertion `alias ON condition` (jest).
- **CA-L13-09** — Noms de tables et vues proposés après `FROM` et `JOIN`, qualifiés ou non (jest).
- **CA-L13-11** — Table trouvée dans un autre schéma : proposée et écrite avec ce schéma (jamais celui par défaut), même nom dans plusieurs schémas, schéma par défaut d'abord, `SELECT *` avec le bon schéma, échec de la recherche globale sans effet, pas d'appel sous 2 caractères, une recherche par préfixe (jest et Galata).
- **CA-L13-10** — Schéma écrit devant toute table ajoutée (par défaut ou choisi, noms cités), nom seul quand le schéma est déjà saisi, aucun `LIMIT` dans le `SELECT *` (jest et Galata).
- **CA-L13-05** — Aucun appel de colonnes en double pour une même table dans une saisie ; erreur serveur silencieuse (jest).
- **CA-L13-06** — Galata : saisie de `clients` dans un éditeur vide → entrée `SELECT * FROM …` en tête, acceptée au clavier ; saisie de `FROM clients JOIN commandes ` → condition `ON clients.id = commandes.client_id` proposée avec son motif.
- **CA-L13-07** — Les libellés et l'aide existent en français et en anglais.

- **CA-L13-16** — Fin de saisie : `"Ventes"."Clients" ` et `"Ventes" ` (guillemet fermant, espace) donnent une chaîne vide ; `public.cl`, `"Ventes".`, `"Ventes"."Cli`, `"Ven`, `a."B ""c".d` sont lus entiers (jest, EXG-L13-16).
- **CA-L13-17** — `FROM "Ventes"."Clients" JOIN "Ventes"."Commandes" ` propose la condition de jointure, avec un schéma par défaut quelconque, sans « Objet introuvable » ; `JOIN "Ventes".` et `JOIN ventes.` listent les tables du schéma (jest, EXG-L13-16).
- **CA-L13-18** — Table sans schéma à gauche du `JOIN`, ou jointe, située hors du schéma par défaut : la condition est proposée ; si la table est dans le schéma par défaut, elle y reste prioritaire (jest, EXG-L13-17).
- **CA-L13-19** — `ventes.clients JOIN ventes.commandes` et `c.` sur un alias de `ventes.clients` retrouvent les colonnes malgré la casse (jest, EXG-L13-18).
- **CA-L13-20** — Table inconnue partout : aucune proposition et la cause est donnée (jest, EXG-L13-18).
- **CA-L13-21** — Une table ajoutée est suivie d'un alias court (`public.clients c`, `ventes.clients_vip cv`, `"Mes Données" md`) ; si `c` est déjà pris dans la requête (`FROM clients c JOIN com…`), la table reçoit un autre alias (`co`) ; une requête `SELECT * FROM schéma.table` propose aussi l'alias (jest, EXG-L13-19).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L13-01 à 05, 07 à 11, 16 à 20 | jest | non |
| CA-L13-06, 10, 11 | e2e Galata (vrai serveur Jupyter, API simulée) | non |
| Validation sur vos vraies tables | manuelle (`docs/A-TESTER.md`) | **oui** |

## Découpage proposé (valeur d'abord)

1. **Tranche 1 — SELECT \*** (EXG-L13-01 à 04) : valeur immédiate, risque faible, aucune nouvelle donnée.
2. **Tranche 2 — jointures** (EXG-L13-05 à 10) : cœur du besoin ; à valider sur vos tables réelles (qualité de l'heuristique).
3. **Tranche 3 — réglages** : liste d'exclusion modifiable (aujourd'hui fixe).

## Questions ouvertes liées

- **Q-19** — Alias : générer un alias pour la table ajoutée ? **Oui** (décision de l'utilisateur, EXG-L13-13). — résolue
- **Q-20** — Chercher une table saisie sans schéma dans les autres schémas ? **Non**, schéma par défaut seulement (accord de l'utilisateur). — résolue
- **Q-21** — Jointures sur **plusieurs colonnes** (clés composées) et **clés étrangères Vertica** : reportées (accord de l'utilisateur) ; à rouvrir si l'heuristique ne suffit pas à l'usage.

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
