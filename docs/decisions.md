# Journal des décisions

Format : `D-nn` — date — décision — raison. Ne jamais supprimer : on ajoute une décision qui remplace l'ancienne, et on la
signale dans l'index ci-dessous. Retour : [synthèse](synthese.md).

## Décisions remplacées ou complétées

Les décisions anciennes restent lisibles telles quelles ; ce tableau dit **laquelle fait foi aujourd'hui**.

| Décision | Sujet | État | Voir |
|---|---|---|---|
| D-01 | connexions via VerticaPy | partiellement remplacée : le fichier est lu directement, sans `verticapy` | D-48 |
| D-10 | une requête à la fois par connexion | complétée : deux voies (utilisateur, catalogue) | D-73 |
| D-11 | annulation = fermeture de la session | précisée : `Connection.cancel()` d'abord | D-25 |
| D-12 | ouverture par `verticapy.connection.vertica_connection` | remplacée | D-48 |
| D-13 | pas de reconnexion automatique | complétée : boîte « S'authentifier » | D-65 |
| D-21 | insertion dans le document au premier plan | remplacée | D-37 |
| D-37 | insertion dans le dernier document utilisé | remplacée : **fenêtre active seulement** | D-70 |
| D-31 | taille estimée avant le mode complet | complétée : estimation **à la demande** | D-70 |
| D-35 | distribution : une release | complétée : deux wheels | D-57 |
| D-40 | portée du filtre (cases à cocher) | remplacée par un sélecteur | D-43 |
| D-41 | deux onglets d'aperçu et de statistiques | remplacée par un onglet unique | D-44 |
| D-52 | limitation du filtre par double-clic | annulée | D-53 |
| D-54 | bouton d'aide « ? » | contenu refondu : l'essentiel d'abord | D-70 |
| D-55 | nom de fichier horodaté `AAAAMMJJ-HHMMSS` | remplacée par `AAAA-MM-JJ_HH-MM-SS` | D-60 |
| D-67 | exception `build_fat_wheel.py` « à trancher » | tranchée : outil de construction, gardé | D-68 |
| D-69 | cache du catalogue | complétée : colonnes par schéma, actualisation d'un schéma ; voie séparée | D-70, D-73 |

### Hypothèses initiales

| H | Hypothèse | Devenue |
|---|---|---|
| H-01 | interface en français, libellés centralisés | remplacée par D-47 : français et anglais |
| H-02 | schémas système masqués par défaut, réglable | retenue (D-14, Q-03) |
| H-03 | `SELECT` généré en SQL brut, gabarits configurables | retenue (D-23, Q-01) |

## Journal

- **D-01** — 2026-11-25 — Connexion à Vertica via les **connexions VerticaPy
  existantes**, choisies par nom. Pas de DSN ODBC, pas de saisie d'identifiants.
  Raison : les connexions sont déjà définies et l'authentification (Kerberos, OAuth)
  est déjà gérée.
- **D-02** — 2026-11-25 — **Pas de glisser-déposer** dans le MVP ; insertion par
  double-clic et menu contextuel. Raison : plus simple à spécifier, à tester et à
  rendre accessible. Réexaminable dans un lot ultérieur.
- **D-03** — 2026-11-25 — **Statistiques sur échantillon** par défaut, avec taille
  d'échantillon configurable ; un mode « table complète » existe sur demande
  explicite. Raison : protéger le cluster.
- **D-04** — 2026-11-25 — Périmètre MVP : arbre, copie/insertion des noms, génération
  de `SELECT`, aperçu. Statistiques en lot 7, juste après.
- **D-05** — 2026-11-25 — JupyterLab **4.x**.
- **D-06** — 2026-11-25 — Tests d'intégration sur un **vrai Vertica** (nom de connexion
  passé en option de test).
- **D-07** — 2026-11-25 — Un seul environnement conda global ; chaque dépendance
  est commentée avec le groupe de fonctionnalités qui l'utilise.
- **D-08** — 2026-11-25 — Squelette généré avec `copier` (`gh:jupyterlab/extension-template`,
  `kind=frontend-and-server`, avec paramètres et tests). Le template actuel utilise
  `jupyter-builder` (et non `hatch-jupyter-builder`) : `environment.yml` conserve
  `hatch-jupyter-builder` en attendant la validation sur l'environnement conda réel.
- **D-09** — 2026-11-25 — Les routes sont dans `handlers.py` (et non `routes.py` comme dans le
  template) pour suivre l'arborescence cible. `asyncio_mode` n'est pas réglé dans pytest :
  `pytest-jupyter` gère ses propres boucles et se bloque avec `auto`.
- **D-10** — 2026-11-25 — RT-06 : **une requête à la fois par connexion, les suivantes
  attendent leur tour** (file FIFO) ; l'attente est bornée par le timeout de l'appelant
  (`TIMEOUT`). Raison : l'arbre (lot 3) émet plusieurs appels en parallèle ; un refus
  produirait des erreurs inutiles.
- **D-11** — 2026-11-25 — Annulation et timeout = **fermeture de la session côté client**
  (repli de Q-14, sans privilège particulier) ; la connexion est rouverte à l'appel suivant.
  `INTERRUPT_STATEMENT` reste à évaluer sur le Vertica réel (Q-14).
- **D-12** — 2026-11-25 — Connexions ouvertes avec `verticapy.connection.vertica_connection(nom)`
  (API publique, ne touche pas à la connexion globale de VerticaPy) ; les noms viennent de
  `available_connections()`. Les messages d'erreur passent par `secrets_filter.sanitize`.
- **D-13** — 2026-11-25 — Q-04 (hypothèse par défaut) : pas de reconnexion automatique ;
  `AUTH_FAILED` est renvoyé et l'interface proposera « Reconnecter ».
- **D-14** — 2026-11-25 — Lot 2 : paramètre `includeSystem` (défaut faux) ajouté à `/schemas`
  et `/search` pour porter `hideSystemSchemas` côté serveur ; plafond serveur de page
  1000, défaut 200 (le réglage `pageSize` reste appliqué par le frontend via `limit`).
- **D-15** — 2026-11-25 — Lot 2 : recherche par sous-chaîne avec `POSITION(LOWER(?) IN LOWER(nom))`
  et non `LIKE` : les caractères `%`, `_`, `\` sont littéraux sans échappement (EXG-L2-08).
  `comment` reste `null` jusqu'au spike Q-12 ; `nullable` vaut `true` pour les vues.
- **D-16** — 2026-11-25 — Lot 3 : l'arbre est un modèle sans React (`src/tree/model.ts`,
  testé avec jest) et une vue React aplatie (`TreeView.tsx`, rôles ARIA `tree`/`treeitem`,
  `aria-level`). Les groupes « Tables » et « Vues » sont ouverts par défaut ; une page du
  serveur mélange tables et vues, la répartition en groupes se fait côté client.
- **D-17** — 2026-11-25 — Lot 3 : la dernière connexion est mémorisée dans l'état JupyterLab
  (`IStateDB`) et lue après `app.restored` (avant, la valeur est absente). Ordre de
  présélection : dernière connexion, `defaultConnection`, la seule connexion s'il n'y en a qu'une.
- **D-18** — 2026-11-25 — Lot 3 : le résultat d'une recherche globale se déplie jusqu'à
  l'objet en chargeant les pages manquantes du schéma (« Charger plus » automatique).
- **D-19** — 2026-11-25 — Lot 4 / Q-13 : liste **statique** de mots réservés dans `src/quoting.ts`
  (liste de la documentation Vertica, comparaison insensible à la casse). Le quoting « seulement
  si nécessaire » n'existe que côté frontend (une seule implémentation, EXG-L4-08) ; le backend
  quote toujours (`quote_ident`). La liste reste à comparer à `v_catalog.keywords` sur le Vertica
  réel (Q-13 reste ouverte pour cette vérification).
- **D-20** — 2026-11-25 — Lot 4 : le double-clic n'ouvre/ferme jamais un noeud (il insère ou copie
  selon `doubleClickAction`) ; Entrée et la flèche droite gardent l'ouverture. Avec
  `doubleClickAction = copy`, le texte copié est celui qui serait inséré.
- **D-21** — 2026-11-25 — Lot 4 / Q-05 (hypothèse par défaut) : « Insérer » cible le document **au
  premier plan** de la zone principale — cellule active d'un notebook ou éditeur de fichier —
  sinon repli sur le presse-papiers avec notification. Les consoles ne sont pas ciblées.
  La sélection multiple ne porte que sur des colonnes d'une même table.
- **D-22** — 2026-11-25 — Lot 5 : les colonnes d'un `SELECT` sont toujours émises dans l'**ordre de
  position du catalogue**, sans doublon, quel que soit l'ordre demandé (déterministe, cohérent
  avec le lot 4). `limit` n'accepte que `null` ou un entier ≥ 1 (les flottants, même `100.0`,
  les chaînes et les booléens sont refusés).
- **D-23** — 2026-11-25 — Lot 5 / Q-01 (hypothèse par défaut) : gabarit `raw` par défaut ; un gabarit
  utilisateur doit contenir `{sql}`. La suite antislash + `n` est lue comme un saut de ligne.
  La contrainte est portée par le schéma des paramètres (`pattern`) : JupyterLab refuse la
  configuration, et l'extension affiche alors une notification et utilise les valeurs par défaut.
  Exemples : `%%sql\n{sql}` ou `vp.vDataFrame("""\n{sql}\n""")`. Q-01 reste ouverte pour que le
  propriétaire choisisse le gabarit par défaut.
- **D-24** — 2026-11-25 — Node.js : **>= 22.12** (les outils de build exigent `^20.19 || >=22.12`).
  `environment.yml` demandait `>=20`, trop permissif ; le paquet Debian bookworm (Node 18) échoue.
  Découvert dans l'environnement d'intégration (Codespace) ; le Dockerfile d'intégration utilise Node 22.
- **D-25** — 2026-11-26 — Lot 1 / Q-14 : l'annulation (et le timeout) appelle d'abord
  `Connection.cancel()` de vertica_python (demande d'annulation du protocole, sur une nouvelle
  socket, appelable depuis un autre thread), puis ferme la session. La coroutine en attente est
  réveillée sans attendre le thread bloqué : une simple fermeture de socket ne le débloque pas
  toujours (CA-L1-11 a échoué sur Vertica réel avant ce correctif). À revérifier côté serveur
  (`v_monitor`) dès qu'une instance sous licence est disponible.
- **D-26** — 2026-11-26 — Première observation sur Vertica réel (26.2.0-4, image `opentext/vertica-k8s`) :
  la session en lecture seule fonctionne avec `SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY`
  (écriture refusée, CA-L1-06) et le timeout réel s'applique (CA-L1-09). **Sans licence**, l'image
  bloque les opérations d'écriture : les tests des lots 2 et 5 (fixture de création de schéma)
  exigent un fichier de licence (voir dépôt d'intégration). Aucune tentative de contournement.
- **D-27** — 2026-11-26 — Lot 6 : les plafonds d'aperçu sont **côté serveur** (`limits.py`) : 1 000 lignes,
  timeout par défaut 30 s, timeout maximal 300 s, modifiables par variables d'environnement du
  serveur Jupyter (`VEXP_PREVIEW_MAX_ROWS`, `VEXP_PREVIEW_DEFAULT_ROWS`, `VEXP_QUERY_TIMEOUT_SECONDS`,
  `VEXP_MAX_QUERY_TIMEOUT_SECONDS`). Le navigateur envoie `rows` et `timeoutSeconds` ; au-delà du
  plafond, `LIMIT_EXCEEDED` **sans requête**. Si l'utilisateur règle `previewMaxRows` plus haut que
  le plafond serveur, le serveur refuse avec un message explicite. Le client choisit l'`executionId`
  (annulation possible pendant l'exécution). Q-11 (`RUNTIMECAP`) n'est pas utilisé : le timeout est
  côté client avec annulation réelle (`Connection.cancel`, D-25).
- **D-28** — 2026-11-26 — Lot 6 : un onglet d'aperçu par table ou vue (rouvrir « Prévisualiser »
  réutilise l'onglet et relance) ; tableau virtualisé maison (lignes et colonnes, hauteur de
  ligne fixe de 24 px, ~300 cellules dans le DOM) plutôt qu'une dépendance supplémentaire.
  Les types affichés viennent du catalogue (`data_type`), pas du curseur.
- **D-29** — 2026-11-26 — Menu contextuel : l'action « Copier le nom qualifié » est renommée **« Copier le
  nom avec schéma »** (l'identifiant de commande `vertica-explorer:copy-qualified-name` ne change pas).
  Ordre pour une table ou vue : « Copier le nom », « Copier le nom avec schéma », « Générer un SELECT »,
  « Insérer », « Prévisualiser » ; pour une colonne : « Copier le nom », « Copier le nom avec schéma »,
  « Insérer » ; pour un schéma : « Copier le nom », « Insérer ».
- **D-30** — 2026-11-26 — Lot 7 / Q-15 : méthode d'échantillonnage **`limit`** = les `n` premières lignes
  (`SELECT … FROM (SELECT <colonnes> FROM s.t LIMIT n) AS sample`). Raison : portable (aucune
  syntaxe à valider), Vertica s'arrête dès `n` lignes lues. Limite connue : biais possible selon
  l'ordre physique des données (premières lignes seulement) ; l'interface l'indique (« premières
  lignes (LIMIT) »). `TABLESAMPLE` n'est **pas** utilisé tant que sa disponibilité n'est pas confirmée :
  `python tools/explore_stats.py CONNEXION SCHEMA TABLE` teste les syntaxes candidates et mesure les
  coûts (à consigner ici, CA-L7-14). Q-15 reste ouverte pour cette mesure.
- **D-31** — 2026-11-26 — Lot 7 / Q-16 : estimation de taille par
  `MAX(SUM(row_count)) … FROM v_monitor.projection_storage` groupé par projection (aucune lecture
  de la table). Hypothèse non vérifiée ; en cas d'erreur ou de vue, `estimatedRows = null` et la
  confirmation le dit. Le calcul de statistiques n'est lancé qu'**après** la confirmation ; l'appel
  d'estimation, léger, précède la boîte de dialogue (CA-L7-07 : « Annuler » ne lance aucun calcul).
- **D-32** — 2026-11-26 — Lot 7 : une seule exécution annulable pour tout un calcul. `Executor.group(id)`
  regroupe les requêtes d'un même `executionId` (≤ 50 colonnes chacune) : l'annulation interrompt la
  requête en cours **et** empêche les suivantes ; un seul timeout global (`statsTimeoutSeconds`, 120 s
  par défaut, plafonné par `VEXP_MAX_QUERY_TIMEOUT_SECONDS`) est réparti sur les requêtes. Plafonds
  serveur : `VEXP_STATS_SAMPLE_ROWS` (100 000) et `VEXP_STATS_MAX_SAMPLE_ROWS` (10 000 000).
  Familles de métriques : numérique, texte, date/heure, booléen ; tout autre type (binaire, géométrie,
  uuid, intervalle, tableaux…) ne reçoit que `nonNull`/`nulls`/`nullRate`.
- **D-33** — 2026-11-26 — **Premiers tests d'intégration sur Vertica réel** (Vertica 25.4.0, image
  `opentext/vertica-k8s:25.4.0-0-minimal`, clé Community de l'image, rapport `RESULTATS-TI.md` du dépôt
  d'intégration, extension @ `4f67336`) : 18 réussis, 2 échoués sur 20. Corrections :
  - **C1** : `conftest.py` n'importait pas la fixture `preview_schema` (erreur « fixture not found »).
    Corrigé, et `stats_schema` (lot 7), oubliée de la même façon, est exposée aussi. Un test
    (`test_fixtures_integration.py`) vérifie désormais que toute fixture est exposée.
  - **C2** : l'attendu de CA-L2-04 était faux (la fixture contient aussi la vue `vue_types`) ; le code
    était conforme à la fiche. Test corrigé (table + vue, puis filtre `kind=table`).
  - **C3** : CA-L1-11 échouait pour une autre raison que la course supposée dans le rapport : la
    requête de vérification **se reconnaissait elle-même** dans `v_monitor.query_requests` (son texte
    contient le motif cherché et elle est en cours). Corrigé par `NOT ILIKE '%v_monitor%'`
    (comme CA-L6-03/04) plus une attente bornée. À rejouer.
  - **Bruit « Future exception was never retrieved »** (`QueryCanceled`) : correctif déjà livré
    (`0cc87ba`, future enveloppante consommée) ; à revérifier au prochain passage.
  Lots 5 et 6 : tous leurs critères sont validés en réel -> statut « terminé ».
- **D-34** — 2026-11-26 — Licence de l'environnement d'intégration : la clé Community embarquée dans
  l'image (`/opt/vertica/config/licensing/vertica_community_edition.license.key`) est acceptée par
  Vertica **25.4**, et **refusée par la 26.1 et au-delà** (« Community Edition license is deprecated and
  no longer supported »). Version d'intégration retenue : 25.4.0.
- **D-35** — 2026-11-26 — Distribution : l'extension est publiée en **release GitHub** (wheel `py3-none-any`
  avec le frontend compilé, sources, `SHA256SUMS.txt`) par un workflow déclenché par un tag `vX.Y.Z`
  (`.github/workflows/release.yml`, procédure dans `RELEASE.md`, installation dans `docs/installation.md`).
  Le dépôt étant privé, le wheel se télécharge dans le navigateur puis s'installe avec `pip` (pas
  d'installation directe par URL sans jeton). `verticapy` et `vertica-python` sont désormais des
  dépendances **déclarées** du paquet (elles manquaient : le code les importe à l'exécution).
  Les workflows du template (`jupyter-releaser`) ne sont pas utilisés.
- **D-36** — 2026-11-26 — Correctif lots 6 et 7 : après **fermeture** de l'onglet d'aperçu ou de statistiques,
  « Prévisualiser » / « Statistiques » ne le rouvraient plus. Cause : fermer un onglet Lumino détache le
  widget sans le détruire, alors que l'extension le gardait en mémoire et ne faisait que l'« activer ».
  Correctif : `onCloseRequest` détruit le widget (l'entrée disparaît de la table des onglets et le suivant
  est recréé), et la commande rattache un widget détaché par précaution. Test e2e de réouverture ajouté
  pour les deux onglets.
- **D-37** — 2026-11-26 — **Règle d'insertion revue avec le propriétaire** (remplace D-21 et la partie
  « notebook » de D-23) après un retour d'usage : « Insérer » affichait une notification mais ne
  changeait rien visible (le document ciblé n'était pas celui au premier plan). Décisions :
  1. **Cible** = le *dernier notebook ou éditeur de fichier utilisé* (focus le plus récent, encore
     ouvert), même si un onglet d'aperçu, de statistiques ou le lanceur est au premier plan ; après
     l'insertion, la cible est amenée au premier plan et reçoit le focus.
  2. **Position (mixte)** : les **noms** (schéma, table, colonnes) vont **au curseur** de la cellule
     active (remplace la sélection) ; le **SELECT généré** va dans une **nouvelle cellule de code sous
     la cellule active** (l'existante n'est pas modifiée). Dans un éditeur de fichier, tout va au curseur.
  3. **Sans notebook ni éditeur ouvert** : copie dans le presse-papiers avec un message explicite
     (« Aucun notebook ni éditeur ouvert : copié dans le presse-papiers (Ctrl+V pour coller) »).
  4. **Retour d'information** : « Inséré dans analyse.ipynb, cellule 3 : … » (fichier et cellule).
  Les consoles ne sont pas ciblées (Q-05 : notebooks et éditeurs de fichier).

- **D-38** — 2026-11-26 — **Exécution n° 2 des tests d'intégration** (`RESULTATS-TI.md`, extension `57f9dc1`,
  Vertica 25.4.0 CE) : **28 réussis, 0 échoué** (lots 1, 2, 5, 6 et 7). Les corrections C1 à C3 de D-33
  sont confirmées en réel : CA-L2-04 et les quatre tests du lot 6 passent, CA-L1-11 passe aussi et le message
  « Future exception was never retrieved » doit avoir disparu avec `0cc87ba`. Lot 7 validé : CA-L7-01 à 04, 08
  à 11, 13, 14 ; la route `/stats` refuse `mode: full` sans `confirm` et `sampleRows` hors plafond.
  Lots 1, 2, 5 et 6 : « terminé ». Restent : lot 3 (test de fumée Galata et tests Galata/jest non exécutés
  dans l'environnement d'intégration), lot 7 (durées de CA-L7-14 à consigner, spike Q-15/Q-16).
  **Observation traitée** : sur une table d'une seule ligne, `stddev` revenait en chaîne `"NaN"` (écart-type
  non défini). Décision : `avg` et `stddev` non définis (NaN) sont renvoyés **`null`** (l'interface affiche
  « — ») ; `min`/`max` restent inchangés (un NaN peut être une vraie valeur d'une colonne flottante).
- **D-39** — 2026-11-26 — **Licence MIT** (remplace BSD-3-Clause du template) et **audit des données sensibles** :
  arbre, historique complet (23 commits de l'extension, 16 du dépôt d'intégration), paquet publié, par motifs
  (jetons, clés privées, URL à identifiants, mots de passe littéraux, e-mails, adresses IP, chemins locaux) et par
  `detect-secrets`. Résultat : **aucun secret ni donnée personnelle**. Constats mineurs : (1) le paquet contenait
  `build_log.json` (chemins absolus de la machine de build) → exclu du wheel et du sdist ; (2) les messages de
  commit portaient une référence de session, retirée de cette copie ; (3) les commits de l'utilisateur dans le dépôt d'intégration portent son prénom et
  son adresse GitHub « noreply ». Garde-fous ajoutés : motifs dans `.gitignore` et `test_aucun_secret.py`.

- **D-40** — 2026-11-26 — **Portée et contexte du filtre** (lot 3) et correction de la recherche globale.
  Cause de l'erreur rouge : la requête de recherche utilisait l'alias `schema`, **mot réservé** de Vertica
  (erreur de syntaxe) ; alias renommés `obj_*`, garde-fou unitaire (CA-L2-17, liste `reserved.py` identique à
  `quoting.ts`) et test réel (CA-L2-15). Choix de l'utilisateur : portée par cases cumulables (Schémas /
  Tables et vues / Colonnes), contexte de schéma automatique (schéma du nœud sélectionné) ou épinglé,
  chargement complet du schéma (plafond 20 000) puis filtre local, colonnes = tables concernées dépliées
  (nouvelle route `GET /columns/search`, EXG-L2-09). L'erreur de recherche affiche désormais le message du serveur.

- **D-41** — 2026-11-26 — **Double-clic = aperçu, bascule aperçu/statistiques, fiche d'objet, statistiques colorées.**
  (1) `doubleClickAction` vaut `preview` par défaut (table ou vue ; schéma et colonne retombent sur l'insertion).
  (2) Boutons « Statistiques » / « Aperçu » dans chaque onglet : ouvrent ou activent l'onglet jumeau sans le
  relancer ni dupliquer. (3) Fiche de l'aperçu : type (table, table temporaire, vue) et date de création via
  `GET /objects/info` (`v_catalog.tables.is_temp_table`, `create_time`) ; **nombre de lignes = estimation**
  (`projection_storage`, déjà utilisée par le lot 7) préfixée « ≈ », pour ne jamais lancer un `COUNT(*)` coûteux ;
  « — » pour une vue. (4) Statistiques : mise en évidence (taux de nulles à 4 niveaux avec barre, clé potentielle,
  constante, entièrement nulle, pastille de type) uniquement avec les variables de thème, infobulles et légende
  (la couleur n'est jamais la seule information).

- **D-42** — 2026-11-26 — **Retour du rapport TI n°3** (`RESULTATS-TI.md`, extension 0.1.2) : 28/28 d'intégration,
  fumée Galata réussi, B1–B6 validés par l'utilisateur. Mesures : **CA-L7-14** échantillon 1000 = 130 ms, complet =
  89 ms sur 10 000 lignes (l'échantillon n'est pas plus rapide à cette taille) ; **Q-15** `TABLESAMPLE(1)` accepté
  (1 814 ms, forme `PERCENT`/`BERNOULLI` refusées), `LIMIT 100000` = 6 ms, donc **`LIMIT` conservé** (sa limite connue :
  premières lignes, non aléatoires) ; **Q-16** `projection_storage` donne la taille exacte sans parcours (2 000 000).
  Corrections : **C4** les intervalles (`relativedelta`) sortaient en `relativedelta(...)` → texte lisible
  (`1 year 2 months 3 days 04:05:06`) ; **C5** les tableaux sortaient avec la représentation Python → chaîne JSON à
  guillemets doubles (RT-12 complété, CA-L6-14/15).

- **D-43** — 2026-11-26 — La portée du filtre passe des trois cases à cocher (jugées trop lourdes) à **un sélecteur
  compact « Filtrer sur »** sur la même ligne que « Limiter à » ; le modèle (`IFilterScope`) est inchangé, le
  sélecteur applique des combinaisons prédéfinies.

- **D-44** — 2026-11-26 — **Aperçu et statistiques dans un seul onglet** (remplace les deux onglets jumeaux de D-41) :
  un `ObjectWidget` par objet contient les deux vues, la bascule en haut n'en affiche qu'une (l'autre reste montée
  mais masquée, ce qui conserve son état). Premier passage aux statistiques = calcul sur échantillon ; un onglet fermé
  est détruit comme avant (D-36).

- **D-45** — 2026-11-26 — **Lot 8, éditeur SQL.** Choix de l'utilisateur : (1) **modifications autorisées avec
  confirmation** à chaque exécution (lever la lecture seule de session n'est donc possible que par une session
  d'écriture **distincte**, ouverte à la demande, jamais utilisée pour les lectures, désactivable par
  `VEXP_SQL_ALLOW_WRITE=0`) ; les lectures gardent la session en lecture seule, qui reste la garantie portée par
  Vertica ; (2) **statistiques par sous-requête** (`FROM (<sql>) AS q`, mêmes modes que le lot 7) ; (3) **une
  requête, plafond de lignes** (défaut 1 000, max 10 000). Le classement lecture/modification est un garde-fou
  d'interface (premier mot), pas la sécurité : une fonction à effet de bord appelée par `SELECT` reste bloquée par la
  session en lecture seule, ou, si l'utilisateur la lance, par l'absence de confirmation d'écriture pour les autres.
  Exceptions documentées dans RT-01 et RT-02.

- **D-46** — 2026-11-26 — **Réalisation du lot 8.** Éditeur : `IEditorServices` de JupyterLab (thème, raccourcis) avec
  l'extension `@codemirror/autocomplete` ; la logique d'auto-complétion (`src/sql/completion.ts`) est séparée de
  CodeMirror pour être testée. Les types des colonnes d'un résultat viennent du curseur (`getTypeName` de
  `vertica_python` : « Integer », « Varchar »… sans longueur), suffisants pour la famille de métriques. Une
  instruction dont le premier mot est inconnu (faute de frappe, `SELEC`) est classée « modification » et demande la
  confirmation : prudence voulue. Les erreurs de la base arrivent avec le code `QUERY_FAILED` et leur message.
  Validé ici sur Vertica 26.2 sans licence : types, sous-requête de statistiques ; écritures et `EXPLAIN` non
  essayés (licence absente) → CA-L8-07 et 09 à rejouer en intégration.

- **D-47** — 2026-11-26 — **Interface bilingue français / anglais** (demande de l'utilisateur ; choix : réglable, messages du
  serveur traduits aussi). Réglage `language` = `auto` (langue de JupyterLab : `fr*` → français, sinon anglais), `fr`, `en`.
  Les libellés sont un dictionnaire par langue lu à l'affichage ; le changement s'applique sans rechargement. Le serveur
  garde le français comme langue de référence et traduit `message` selon `X-Vexp-Language` (`i18n.py`, table de motifs,
  test qui balaie tous les `ExplorerError` du code). Limites connues : le schéma de réglages JSON, les textes `describedBy`
  des commandes et les messages de la base Vertica ne sont pas traduits ; si les réglages sont refusés (gabarit invalide),
  la langue retombe sur `auto`. Les tests Galata fixent `language: fr` (config) sauf `i18n.spec.ts`.

- **D-48** — 2026-11-26 — **Sortie de VerticaPy : connexions lues dans le fichier au format VerticaPy** (étude puis choix de
  l'utilisateur : « option 1 »). VerticaPy ne servait qu'à `available_connections()` et `vertica_connection()` (une
  couche de lecture de fichier), mais imposait ~24 Mo, pandas, scipy, matplotlib, plotly… et ~1 s d'import. Le module
  `connection_file.py` reprend `get_connection_file`, `get_confparser`, `available_connections` et `read_dsn` de
  VerticaPy 1.1.1 : même emplacement (`VERTICAPY_CONNECTION`, sinon `~/.vertica/connections.verticapy`), même INI,
  mêmes conversions d'options, même option `env` ; **un fichier écrit par `new_connection` fonctionne tel quel** (test de
  parité CA-L1-18 contre `verticapy.connection.read.read_dsn`, ignoré si VerticaPy est absent). Écarts voulus :
  lecture seule (rien n'est créé : VerticaPy fait `makedirs ~/.vertica`), `backup_server_node` lu par
  `ast.literal_eval` (VerticaPy utilise `exec`), `session_label` propre, refus des `..` testé sur le chemin brut (le
  contrôle de VerticaPy porte sur le chemin normalisé et ne détecte rien). Constat : dans VerticaPy 1.1.1,
  `validate_path` ne renvoie rien, donc `VERTICAPY_CONNECTION` y est inutilisable sans chemin explicite ; ici, il
  fonctionne. Pas de rafraîchissement OAuth (comme `vertica_connection` de VerticaPy : `oauth_refresh_token` n'est
  traité que par `verticapy.connection.connect`). Les règles d'`AGENTS.md` (« ne pas lire le fichier ») sont
  remplacées par « seul `connection_file.py` le lit ». pyodbc écarté : dépendance système, annulation et types à
  revalider, hors règle « Python et conda-forge d'abord ». À valider en réel : B7 (Kerberos, OAuth) via le fichier.

- **D-49** — 2026-11-26 — **Lot de corrections d'interface** (liste `docs/problemes-interface.md`, P-01 à P-10).
  Échantillon des statistiques par défaut : **10 000** lignes (était 100 000). Filtre : **plus d'épinglage** ; le contexte
  est un **interrupteur** « Schéma sélectionné » (activé par défaut) ; la portée est **un seul type** (Tout par défaut,
  Table, Vue, Schéma, Colonne) au lieu de combinaisons ; « Tout » interroge donc aussi les colonnes. Actualisation
  (⟳) : relit les schémas **puis** recharge schémas, tables et colonnes déjà chargés, en gardant l'état ouvert et la
  sélection (cause : `refresh()` ne rechargeait que le niveau du nœud sélectionné et jamais la liste des schémas) ; les
  caches d'auto-complétion sont vidés. Aperçu : « Lignes suivantes » **ajoute** les paquets sous les lignes affichées
  (`offset` serveur, `LIMIT n OFFSET k`), plafond d'affichage 20 000 lignes, avertissement sur l'ordre non garanti, pas
  de « Précédent ». Titre d'onglet = `schéma.objet`. Bouton « Exécuter » en couleur d'accent ; la bascule ne rétrécit plus.
  Hypothèses prises sans retour de l'utilisateur : onglet SQL titré « SQL n » ; interrupteur activé par défaut.

- **D-50** — 2026-11-26 — **Rapport TI n°4** (`RESULTATS-TI.md`, extension `87c7c95`) : 30 réussis sur 31, fumée Galata
  réussie ; **CA-L2-15** (recherche globale) et **CA-L2-19** (fiche d'objet) validés sur Vertica réel 25.4. Le seul échec,
  **C6** (`CA-L2-16`), venait du test : il cherchait `montant` dans la vue `vue_types`, qui n'a que `id` et `nom`.
  Corrigé : le test cherche `nom` (présent dans la table et la vue) et vérifie que `montant` n'est que dans la table. Aucun
  changement du code ni de la fiche (le comportement de `/columns/search` était correct).

- **D-51** — 2026-11-26 — **Rapports TI n°5 et n°6** (`RESULTATS-TI.md`, branche `resultats-ti-n4` du dépôt d'intégration) :
  intégration 32/33 puis 33/33 attendu après C6 ; lot 8 validé sur Vertica réel par l'API (écriture sans puis avec
  confirmation, `ROLLBACK` puis session d'écriture réutilisable, visible depuis une autre session `vsql`, statistiques d'une
  jointure, refus de `/sql/stats` sur `INSERT`/`EXPLAIN`). **C7** (`INSERT … VALUES (1), (2)` → `explode` absente) venait de
  l'environnement d'intégration (paquet `ComplexTypes` non installé par `bootstrap-catalog`), corrigé côté TI, rien à faire
  ici. **C8, vraie anomalie** : `assert_read_only` (exécuteur) refusait tout `;` même dans une chaîne, un identifiant, `$$…$$`
  ou un commentaire, alors que `prepare` les acceptait ; les tests unitaires de `prepare` ne passaient pas par l'exécuteur.
  Corrigé : `assert_read_only` utilise la même analyse lexicale (`mask_code`) et des tests de bout en bout (service, API,
  statistiques) couvrent ces cas. **C9** : les types d'un résultat SQL viennent du curseur (`Integer`, `Varchar`…), ceux de
  l'aperçu du catalogue (`int`, `varchar(80)`) ; **choix : documenter** (fiche du lot 8, exemple corrigé) plutôt
  qu'harmoniser, car les familles de métriques n'en ont pas besoin. **C10** : `python-docx` déclaré dans l'extra `test`.
  **C11** : test de fumée du dépôt d'intégration, déjà corrigé là-bas. Point de sécurité noté dans `docs/installation.md` :
  un JupyterLab sans authentification permet les écritures confirmées.

- **D-52** — 2026-11-26 — **Limitation du filtre à un schéma par double-clic** (demande de l'utilisateur ; remplace
  l'interrupteur « Schéma sélectionné » de D-49 / P-06, que l'épinglage supprimé en P-05 ne contredit plus : la nouvelle
  notion est visible et retirable). Par défaut le filtre porte sur *tous les schémas* ; un **double-clic sur un schéma**
  l'affiche entre parenthèses à côté de « Filtrer sur », avec une croix qui le retire. Le choix ne suit plus la sélection
  de l'arbre, est levé au changement de connexion et si le schéma disparaît après actualisation. Conséquence : le
  double-clic sur un schéma ne copie ni n'insère plus son nom, quel que soit `doubleClickAction` (« Insérer » reste dans
  le menu contextuel). Retirés : `contextMode`, `setContextMode`, le suivi de la sélection et l'interrupteur (CSS, libellés).

- **D-53** — 2026-11-27 — **Retour arrière sur le double-clic d'un schéma** (demande de l'utilisateur ; corrige D-52).
  Le double-clic sur un schéma redevient l'insertion ou la copie de son nom (selon `doubleClickAction`, l'aperçu n'existant
  pas pour un schéma) ; il ne touche plus au filtre. La limitation du filtre à un schéma n'est accessible **que par le menu
  contextuel** : « Limiter le filtre à ce schéma », sur un schéma, une table, une vue ou une colonne (le schéma du nœud est
  retenu ; hypothèse : tous les types de nœuds, comme l'ancien épinglage). Le reste de D-52 est conservé : indication
  `(tous les schémas)` / `(schéma ✕)` à côté de « Filtrer sur », croix de retrait, levée au changement de connexion et à la
  disparition du schéma. Aussi : les deux commentaires du code qui écrivaient « inserer » (`actions/controller.ts`,
  `actions/select-form.ts`) sont corrigés en « insérer » ; l'interface affichait déjà « Insérer ».

- **D-54** — 2026-11-27 — **Bouton d'aide « ? »** (demande de l'utilisateur) dans le panneau, l'aperçu, les statistiques et
  l'éditeur SQL. Choix : une **boîte de dialogue** (titre de l'écran, 4 à 5 puces, bouton « Fermer », Échap) plutôt qu'une
  info-bulle, pour que le texte reste lisible et accessible ; textes dans `labels.ts`, bilingues (une chaîne par aide, puces
  séparées par un retour à la ligne), garde-fou de parité dans `labels.spec.ts`. Le bouton est dans la barre de l'aperçu et
  de la vue statistiques (donc visible sur chaque vue de l'onglet partagé), non dans la bascule.

- **D-55** — 2026-11-27 — **Lot 9 : fichiers SQL, export CSV, historique** (demande de l'utilisateur). Écriture : par l'**API de
  contenus de Jupyter Server** dans le **répertoire courant de l'explorateur de fichiers** (donc sur le disque du serveur, sans
  téléchargement du navigateur, avec les droits et la racine du serveur) ; boîte « Enregistrer sous » (nom proposé horodaté),
  **jamais d'écrasement** (suffixe `-1`, `-2`…), noms validés (pas de `/`, `\`, `..`, point initial, 150 caractères). CSV : UTF-8
  sans BOM, virgule, `\n`, NULL vide, **seulement les lignes affichées** (aperçu avec « Lignes suivantes », résultat SQL,
  statistiques), valeurs tronquées signalées ; en-têtes des statistiques stables (non traduits). Je l'ai aussi ajouté au
  résultat de l'éditeur SQL (non cité mais même mécanisme). Historique : 100 requêtes, **texte seulement**, plus récente
  d'abord, doublons consécutifs fusionnés, partagé entre les onglets, **conservé dans l'espace de travail** (`IStateDB`, donc un
  fichier sur le serveur : hypothèse prise sans retour, voir **Q-18**) ; le texte remplacé par un rappel ou un fichier est gardé
  dans l'historique d'abord. Chargement d'un fichier : sélecteur de fichiers de JupyterLab (fichiers du serveur, pas du
  navigateur), découpage par la même analyse lexicale que le serveur, **dernière instruction dans l'éditeur, précédentes dans
  l'historique** dans l'ordre du fichier, rien d'exécuté. Aucun changement du serveur Python.
- **D-56** — 2026-11-27 — **Lot 10 : repérage des zones cliquables, libellés, filtres de fichiers** (demande de l'utilisateur :
  « sobre et léger, mais on ne sait pas où cliquer »). Constat : les boutons étaient sans bordure ni fond (`border: none`,
  fond transparent), donc indiscernables d'un texte. Réponse minimale, **uniquement des variables `--jp-*`** (clair et sombre
  suivent le thème) : bordure fine et fond du thème sur tous les boutons (icônes de l'en-tête : bordure au survol seulement) ;
  survol teinté de la couleur d'accent (`--jp-brand-color4`, bordure `--jp-brand-color2`) ; liseré d'accent à gauche des lignes
  de l'arbre ; indicateur « › » discret, accentué au survol, sur les résultats de recherche, l'historique et les colonnes du
  dialogue SELECT. Rien d'autre ne change (couleurs, icônes, mise en page, comportements). Libellés **dans les deux langues** :
  « Exporter en CSV » / « Export to CSV » (voir D-58), « Charger un script SQL » / « Load a SQL script »,
  « Sauvegarder en SQL » / « Save as SQL ». Fichiers : le sélecteur de lecture ne montre que les dossiers et les `.sql`
  (insensible à la casse, `extensionFilter`) ; à l'écriture l'extension est imposée et rappelée dans la boîte (pas de liste de
  fichiers : le nom est saisi, le fichier va dans le répertoire courant, D-55).
- **D-57** — 2026-11-27 — **Deux wheels dans chaque release** (demande de l'utilisateur : environnement JupyterLab sans accès
  réseau ni droits sur conda). En plus du wheel de l'extension, un wheel **« tout compris »** : l'extension et **toutes** ses
  dépendances Python (`jupyter_server`, `vertica-python`… une soixantaine de paquets ; ni Python ni JupyterLab), pour **Python 3.14
  / Linux x86_64 (manylinux 2.28)**, construit par `tools/build_fat_wheel.py`. Un seul fichier remplace le zip multi-fichiers
  essayé en bêta. Choix de construction : contenu et `.dist-info` de chaque dépendance rangés sous `<ext>.data/purelib|platlib`
  (pip refuse plusieurs `.dist-info` à la racine d'un wheel) donc `pip list`/`pip check`/`importlib.metadata` voient chaque
  dépendance et `pip uninstall` retire tout ; `Requires-Dist` retirés (rien n'est cherché sur un index) ; étiquette
  `cp314-cp314-manylinux_2_28_x86_64` (pip refuse une autre version de Python ou plateforme plutôt que d'installer de mauvais
  binaires). Le workflow l'installe **sans réseau dans un Python 3.14 vierge** avant publication et propose un **essai sans
  publication** (case « Publier la release » décochée). Précaution documentée : en `--user`, les dépendances embarquées passent
  avant celles de l'environnement. Les scripts de commande des dépendances ne sont pas créés.
- **D-58** — 2026-11-27 — **Le bouton CSV suit la langue** : « Exporter en CSV » (français) et « Export to CSV » (anglais), à la
  demande de l'utilisateur (corrige D-56, qui le gardait en anglais dans les deux langues).
- **D-59** — 2026-11-27 — **Lot 11 : filtres et tris des tableaux, éditeur SQL à plusieurs requêtes** (demande de l'utilisateur).
  *Tableaux* : sous chaque en-tête (aperçu, résultat SQL, statistiques), une zone de **filtre libre** avec auto-complétion (natif
  `<datalist>`, valeurs de l'échantillon, 50 au plus) et un **tri** au clic sur le nom (croissant, décroissant, aucun). Tout est
  **local, sur les lignes en mémoire** : aucune requête, aucune route nouvelle. Syntaxe volontairement courte : texte = contient
  (casse ignorée), `=`, `!`, `>` `>=` `<` `<=`, `NULL`/`!NULL`, `a|b` ; NULL n'est jamais « contenu » (il faut `NULL`) ; NULL toujours
  en dernier au tri. Les filtres se combinent en ET ; un nouveau résultat remet tout à zéro, « Lignes suivantes » les conserve ;
  « Exporter en CSV » suit filtres et tri. Statistiques : filtre sur le texte affiché, tri et comparaisons sur la valeur
  numérique (le taux de NULL en pourcentage). *Éditeur* : plusieurs requêtes séparées par `;` ; « Exécuter » lance la
  **sélection**, sinon la **requête sous le curseur** (les espaces et commentaires qui la précèdent lui appartiennent, un curseur
  juste après son `;` aussi), sinon la **première** (curseur dans les espaces après la dernière requête ou entre deux `;`). Une
  exécution = une requête (le serveur refuse toujours plusieurs requêtes, son message dit désormais d'en sélectionner une
  seule). Seule la requête lancée entre dans l'historique ; la carte du résultat la rappelle. **Chargement d'un fichier** : tout
  le texte dans l'éditeur, **rien dans l'historique** (pas même le brouillon remplacé : lecture littérale de la demande ; le
  rappel depuis l'historique garde, lui, le brouillon). Remplace EXG-L8-09 (choix du texte lancé) et EXG-L9-06/07 (chargement).
- **D-60** — 2026-11-27 — **Lot 12 : mise en œuvre de l'audit UX** (accord de l'utilisateur sur l'ensemble des propositions de
  l'audit UX, y compris les libellés G1 qu'il avait lui-même fixés au lot 10). Choix notables : *recherche* (C1) : les
  deux sources restent distinctes (arbre filtré des schémas chargés, résultats des autres schémas) parce qu'elles viennent de
  données différentes ; on les rend lisibles (groupes, terme en gras, libellé de l'arbre) plutôt que de remplacer l'arbre.
  *Copie* (E1) : sélection en coordonnées d'affichage (suit filtre et tri), TSV collable dans un tableur, NULL vide ; menu
  contextuel propre au tableau (le menu de JupyterLab ne sait pas viser une cellule). *Largeurs et sélection* (E3) : état par
  onglet, sans effet sur le cache des lignes visibles (compteur de version séparé). *Erreur SQL* (F1) : position lue dans
  « at character N » ou « Position: N », best-effort ; sans position, seul le bloc d'erreur change. *Fichiers* (B1) : boîte
  propre à l'extension (nom + dossier modifiable) au lieu de `InputDialog`. *Nom de fichier* (B2) : `AAAA-MM-JJ_HH-MM-SS`
  (remplace `AAAAMMJJ-HHMMSS` de D-55). *Contrastes* : teintes mélangées au texte du thème pour les niveaux de NULL.
  Mesures : 10 éléments, ratios 4,59 à 16 (clair) et 5,64 à 12,5 (sombre) ; panneau sans débordement à 250 px (largeur
  minimale de la barre latérale JupyterLab).
- **D-61** — 2026-11-27 — **Lot 13 spécifié : auto-complétion SQL pour `SELECT *` et jointures** (demande de l'utilisateur, product
  owner : questions posées puis spécification à valider). Décisions : `SELECT *` seulement **en début de requête** quand le
  texte est un nom de table seul (pas après `FROM`) ; jointures par **heuristique noms et types** (pas de clés étrangères Vertica
  dans cette version, pas de route serveur nouvelle) ; **INNER JOIN** seulement ; « proche » au niveau **raisonnable**
  (identique, `id` ↔ `<table>_id`, singulier/pluriel ; pas de distance d'écriture). **Alias générés** pour la table ajoutée
  (accord ultérieur de l'utilisateur, Q-19 tranchée) ; les deux tranches livrées ensemble ; noms de tables proposés après `FROM`/`JOIN`. Liste d'exclusion des colonnes génériques
  (dates de création, libellés…) pour limiter les faux positifs. Découpé en trois tranches (`SELECT *`, jointures, réglages).
  Fiche `specs/lot-13-completion-select-jointures.md`, en attente de validation avant tout code.
- **D-62** — 2026-11-27 — **Auto-complétion SQL : schéma systématique et plus de `LIMIT`** (retours de l'utilisateur après la 0.4.0).
  (1) Toute table ajoutée par l'auto-complétion est écrite **avec son schéma** (`public.clients`), après `FROM`, `JOIN` et en début de
  requête ; seule exception : un nom déjà précédé d'un schéma saisi. (2) Le `SELECT *` généré **ne contient plus de `LIMIT`** (le
  plafond d'affichage de l'éditeur, « Lignes max. », protège déjà l'écran) ; le réglage `selectDefaultLimit` ne sert plus qu'à la boîte
  « Générer un SELECT ». Remplace la limite par défaut de 100 de D-61.
- **D-63** — 2026-11-27 — **Auto-complétion SQL : le schéma écrit est celui où la table est trouvée ; plus de `LIMIT 100` dans « Requête SQL »**
  (retours de l'utilisateur sur D-62). (1) Un nom non qualifié est cherché dans le schéma par défaut **et dans tous les schémas**
  (recherche globale existante, à partir de 2 caractères) ; chaque proposition est écrite avec son propre schéma ; hors schéma par
  défaut, le libellé contient le schéma ; schéma par défaut d'abord. Révise Q-20 (« schéma par défaut seulement »). (2) Le
  `SELECT *` pré-rempli par « Requête SQL » du menu contextuel n'a plus de `LIMIT 100`, comme celui de l'auto-complétion.
- **D-64** — 2026-11-28 — **Lot 14 spécifié : authentification Kerberos et LDAP** (demande de l'utilisateur, product owner : parcours
  décrit puis questions). Décisions : tentative actuelle **toujours en premier** ; la suite seulement sur échec d'authentification ;
  **sonde de négociation** (première demande d'authentification de Vertica : aucune / mot de passe / Kerberos / OAuth ; LDAP est
  indiscernable d'un mot de passe côté client) pour ordonner les méthodes ; login par la variable d'environnement `kerberos_user_name` puis
  saisie, domaine par défaut par `KERBEROS_DEFAULT_REALM` ; Kerberos si `krb5.conf` présent, avec `kinit` si aucun ticket valide ; LDAP ensuite. **Tests par simulation + script de
  diagnostic** à lancer chez l'utilisateur ; **mot de passe jamais conservé** ; **un seul essai** par méthode (pas
  d'enchaînement avec un mot de passe refusé, pour ne pas verrouiller le compte). Livraison en trois tranches (socle et LDAP,
  sonde et diagnostic, Kerberos). Fiche `specs/lot-14-authentification-kerberos-ldap.md`, en attente de validation.

- **D-65** — 2026-11-28 — **Lot 14 réalisé (tranches 1 à 3, testé par simulation)** : module `auth.py` (sonde de la première demande
  d'authentification du serveur, `klist`/`kinit` avec mot de passe sur l'entrée standard, un seul essai par méthode, repli LDAP
  seulement si Kerberos échoue pour une autre cause qu'un mot de passe refusé) ; routes `GET /connections/<nom>/auth-info` et
  `POST /connections/<nom>/authenticate` ; boîte « Authentification requise » (login mémorisé, mot de passe jamais conservé) ;
  reprise automatique de la requête SQL, y compris sur la session d'écriture. Défauts retenus : `KRB5_CONFIG` (sinon
  `/etc/krb5.conf`), avertissement sans blocage si la connexion n'est pas chiffrée, module `kerberos` seulement dans
  `environment.yml` (pas dans le wheel « tout compris »), cache de tickets par défaut. Le comportement réel de la sonde reste à
  confirmer avec `tools/diagnose_auth.py` (B23) ; en cas d'échec de la sonde, Kerberos puis LDAP sont essayés.

- **D-66** — 2026-11-29 — **Allègement des dépendances** (branche `chore/allegement-dependances`, pré-version `0.5.1-beta.1`) :
  retraits appliqués listés dans `docs/dependances.md` § 6 ; `lib0` et `vscode-languageserver-protocol` conservés (compilation) ;
  `pytest-cov`, `verticapy`, `python-docx`, `pre-commit` conservés en attendant décision.
- **D-67** — 2026-12-01 — **Aucun flux vers l'extérieur, vérifié** : `test_aucun_reseau.py` contrôle le code livré (paquet,
  `tools/`, `src/`) : URL externes, modules réseau, appels du navigateur, téléchargements. Exception documentée :
  `tools/build_fat_wheel.py` (`pip download`), à trancher (`docs/securite-reseau.md`). Le contrôle réel du poste relève du
  pare-feu/proxy et des miroirs internes, hors du dépôt.
- **D-68** — 2026-12-01 — **Blocage des connexions vers Internet** : le processus serveur de l'extension installe un hook d'audit
  Python (`reseau.py`) qui refuse tout `socket.connect` vers une adresse publique (boucle locale, réseaux privés autorisés).
  Le contrôle du code livré (D-67) est conservé. `tools/build_fat_wheel.py` (`pip download`) est un outil de construction hors
  poste : **gardé**. Limites documentées dans `docs/securite-reseau.md` (noyaux, DNS, sortie du poste). À valider sur le pod :
  Vertica interne se connecte bien.

- **D-69** — 2026-12-01 — **Cache du catalogue** (P-12) : `Catalog` garde par connexion schémas, objets, genres et colonnes, lus de
  `v_catalog` (`schemata`, `tables`, `views`, `columns`, `view_columns`) ; vide au démarrage, rempli au premier besoin, 24 h, ⟳ vide et
  relit. Les objets arrivent avant les colonnes (chargement en arrière-plan) ; les méthodes qui ont besoin des colonnes attendent
  la fin. Les projections (`v_monitor`) ne sont jamais dans le cache. La fiche d'objet reste en requête directe. Côté navigateur, la
  génération du catalogue (`catalog-generation.ts`) vide les caches de l'auto-complétion après ⟳. Limite connue : le chargement passe
  par la même file d'exécution que les requêtes de la connexion, donc les requêtes SQL de cette connexion attendent pendant le
  chargement des colonnes ; à mesurer sur le vrai Vertica (≈ 100 000 colonnes).

- **D-70** — 2026-12-02 — **Reste à faire traité** : (1) colonnes chargées **par schéma** à la demande, le chargement global
  passe en arrière-plan (P-19) ; (2) délai des chargements du catalogue porté à 600 s (P-18) ; (3) « Actualiser ce schéma » :
  route `POST connections/<nom>/schemas/<schéma>/catalog/refresh`, entrée du menu contextuel (P-12) ; (4) insertion uniquement
  dans la fenêtre active, notebook ou fenêtre SQL (P-14) ; (5) estimation de taille à la demande dans la confirmation (P-15) ;
  (6) menu contextuel par thèmes : Copier | Insérer et générer | Explorer | Filtrer | Catalogue (P-17) ; (7) aides refondues :
  « L'essentiel » en tête, sections repliables (P-16) ; (8) boutons d'erreur qui passent à la ligne (P-11) ; (9) suggestions :
  tables de la requête courante seulement, et explication visible quand une erreur vide la liste (P-13, P-20) ; (10) barre gauche :
  état du catalogue sous la connexion, portée « Filtrer sur » lisible en une phrase. Limite : la cause exacte de la perte
  d'auto-complétion (P-20) n'est pas reproduite sur Vertica ; le code et les tests unitaires ne la reproduisent pas.

- **D-71** — 2026-12-02 — **P-15 complété pour l'aperçu** : l'estimation du nombre de lignes (`projection_storage`) n'est plus lancée
  à l'ouverture de l'aperçu ; la fiche de l'objet affiche un bouton « Estimer le nombre de lignes » (table seulement), avec attente,
  « Réessayer » en cas d'erreur, et deux clics rapprochés = une seule requête. D-70 n'avait traité que la confirmation des statistiques.
  Spécification corrigée : EXG-L6-11, CA-L6-12 (lot 6).
- **D-71** — 2026-12-02 — **Revue de la documentation et abandon du docx** : (1) la synthèse `docs/synthese-spec.docx` (générée) est
  abandonnée au profit de `docs/synthese.md`, point d'entrée humain avec neuf schémas SVG **générés** par `tools/build_schemas.py` ;
  (2) `tests/test_documentation.py` vérifie que les schémas sont à jour, que les liens relatifs existent et que la synthèse renvoie vers
  chaque document ; (3) `docs/cache-catalogue.md` décrit le cache ; (4) l'audit UX et la refonte graphique, terminés, sont retirés (historique git) ; (5) `questions-ouvertes.md` ne garde que les questions ouvertes (Q-26 à Q-29 ajoutées) ; (6) `A-TESTER.md` est
  un seul tableau trié ; (7) `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, vision, architecture, règles transverses et installation sont
  remis à jour (routes d'authentification et de cache, règle d'insertion, RT-20 et RT-21). **Constat** : les lectures du catalogue et
  les requêtes d'une connexion partagent un seul verrou (D-10) ; une requête lancée pendant un chargement peut échouer en
  `TIMEOUT` et la lecture des colonnes d'un schéma peut attendre le chargement global : suivi en Q-28, non corrigé.
- **D-72** — 2026-12-02 — **Garde réseau côté navigateur** (demande de l'utilisateur) : (1) `requestAPI` refuse toute URL d'une autre
  origine que la page (`NETWORK_BLOCKED`), avant l'envoi ; (2) `watchExternalRequests` (`PerformanceObserver`) signale, une fois par hôte,
  les requêtes `fetch`, XHR et `sendBeacon` vers une autre origine, quelle qu'en soit la source ; (3) tests jest (origine, refus,
  surveillance) et Galata (avertissement visible) ; (4) `test_aucun_reseau.py` couvre toujours `src/`. La surveillance **signale sans
  bloquer** ; bloquer tout le navigateur demanderait une politique CSP `connect-src 'self'`, non activée (Q-30).
- **D-73** — 2026-12-02 — **Deux voies, délais, limites, Vertica 26+** (demande de l'utilisateur) : (1) chaque connexion a **deux
  verrous et deux sessions** en lecture seule : la voie *utilisateur* (aperçu, statistiques, éditeur SQL) et la voie *catalogue* ; le
  chargement du catalogue ne retarde plus les requêtes, et inversement ; la session du catalogue s'ouvre à la demande (ou à
  l'authentification pour un mot de passe, qui n'est pas gardé) et, si elle ne s'ouvre pas, le catalogue se **replie** sur la voie
  utilisateur ; une connexion ouvre une session Vertica de plus ; (2) délai des requêtes ponctuelles du catalogue : **60 s** (les
  chargements gardent 600 s, déjà au-dessus d'une minute) ; délai des requêtes de l'utilisateur : **1800 s** par défaut et au maximum
  (`queryTimeoutSeconds`, `VEXP_QUERY_TIMEOUT_SECONDS`, `VEXP_MAX_QUERY_TIMEOUT_SECONDS`) ; les statistiques gardent 120 s ;
  (3) limite du catalogue : la lecture serveur est déjà à **2 000 000** lignes (au-dessus de 1 000 000, inchangée) ; la limite de
  l'**arbre** (`MAX_SCHEMA_OBJECTS`) **reste à 20 000** (demande de relèvement retirée à la revue de l'utilisateur) ; (4) **Vertica 26 et plus** est la version
  visée (Q-26 résolue) ; les tests d'intégration automatiques restent sur la 25.4 Community, hors cible. Reste en suspens (Q-28) :
  la lecture des colonnes d'un schéma attend la lecture globale, qui est sur la même voie.
- **D-74** — 2026-12-02 — **Fin des pré-versions** (décision de l'utilisateur) : plus de versions bêta (`X.Y.Z-betaN`). La prochaine
  version publiée sera la **0.6.0**, sans pré-version intermédiaire. Les versions déjà publiées (0.5.1-beta.1 à beta.3) restent telles
  quelles. Conséquence : la version de `package.json` passe à `0.6.0` seulement au moment de la publication, et la section du changelog
  s'intitule `## 0.6.0 — date`. Le critère de passage à une 1.0 (Q-27) reste à définir.
- **D-75** — 2026-12-02 — **Authentification et bloc d'erreur** (demande de l'utilisateur) : (1) dans la boîte d'authentification,
  Entrée valide le formulaire ; le pied de dialogue (qui captait Entrée et annulait) est supprimé, « Annuler » reste dans le formulaire
  et la croix ferme ; (2) sans ticket Kerberos, « Se connecter » est mis en avant et « Annuler » devient discret
  (`src/auth/ticket.ts`) ; (3) le bouton « Copier l'erreur » est retiré du bloc d'erreur, avec ses libellés (EXG-L12-15 mise à jour).
  Le détail technique reste repliable.
- **D-86** — 2026-12-03 — **Publication vers l'extérieur par un dépôt dédié** (demande de l'utilisateur) : la copie externe vit dans
  `blabalme/jupyterlab-extension-vertica-external-conda` et remplace la branche `external-integration`. Ce dépôt reprend les règles propres
  à la copie (épurée : pas de CI GitHub, pas de licence, aucune référence au dépôt d'origine ni trace d'agent ; un commit par mise à
  jour, au-dessus de l'existant) et **remplace le build Python (pip, wheel) par un build conda**. Une règle d'agent (`AGENTS.md`,
  « Publication vers l'extérieur ») dirige toute demande de publication externe vers ce dépôt. Le build de ce dépôt-ci reste Python.
- **D-87** — 2026-12-03 — **Exécutions longues en arrière-plan** (demande de l'utilisateur) : une requête SQL de 90 s échouait vers 30 s
  dans l'éditeur alors qu'elle passait dans un notebook et que le délai demandé était de 30 min. Cause retenue (non reproduite ici) : les
  POST d'exécution restaient ouverts sans échanger un octet ; un proxy qui coupe les connexions HTTP inactives les tue, un notebook
  passant par un WebSocket. L'extension ne produit pas le message vu (« server didn't respond in time »). Choix : les quatre POST longs
  acceptent `"async": true` et rendent `202` aussitôt ; le résultat se lit par `GET /executions/{id}` (interrogation à intervalles
  croissants, 150 ms à 1,5 s) ; registre en mémoire, 10 minutes et 200 exécutions au plus. Le mode synchrone reste disponible. Écartée :
  l'envoi d'octets de maintien dans la réponse (erreurs rendues avec un code 200, inefficace derrière un proxy qui met en tampon).
- **D-88** — 2026-12-03 — **Menu « État du catalogue » et taille du cache** (demande de l'utilisateur) : la ligne d'état du panneau ne
  montre plus le nombre d'objets et de colonnes ; ces effectifs et la **taille estimée du cache en ko** sont dans un menu dédié, ouvert
  par « État du catalogue… » du menu ⋯. La taille est une estimation (`sys.getsizeof` sur les conteneurs du cache, chaque objet compté
  une fois ; `memsize.py`), calculée **à la demande** par `GET …/catalog?size=true` pour ne pas alourdir le suivi du chargement. Elle
  ne remplace pas la mesure de la mémoire du processus (B25, B26, B40).
- **D-89** — 2026-12-03 — **Auto-complétion : identifiants entre guillemets et tables sans schéma** (signalement de l'utilisateur) : après
  `JOIN "Schéma"."Table" ` l'éditeur répondait « Suggestions indisponibles : Objet introuvable » en cherchant `schéma.schéma` sans guillemets.
  Cause : la fin de saisie était lue par une expression régulière « depuis la fin » qui prenait le guillemet **fermant** pour un guillemet
  ouvrant (`" ` jusqu'au curseur) ; la table devenait `Schéma` sans schéma, cherchée dans le schéma par défaut. Les guillemets eux-mêmes
  n'étaient pas en cause : ils sont posés par la règle d'affichage (majuscule, accent, espace, mot réservé → guillemets, RT-10). Correctifs :
  (1) `chainBefore` lit la chaîne d'identifiants en appariant les guillemets de gauche à droite ; (2) une table sans schéma est cherchée dans
  le schéma par défaut puis dans les autres schémas, ses colonnes venant du schéma trouvé (le schéma par défaut était supposé à tort) ;
  (3) la casse n'est plus significative (Vertica ne la distingue pas). Reste ouvert : Q-52 (guillemets inutiles autour des noms qui ne
  diffèrent que par la casse).
- **D-90** — 2026-12-03 — **Cache du catalogue compact, lu au fil de l'eau** (demande de l'utilisateur : catalogue de 300 Mo pour ≈ 1 million de
  colonnes) : les colonnes sont stockées **par table en colonnes** (noms, types, nullabilités en octets, positions) avec un réservoir de
  chaînes partagées (`colstore.py`) ; la requête SQL reste **unique** mais ses lignes sont lues par paquets de 20 000 (`consumer` de
  l'exécuteur) au lieu d'être gardées en liste puis recopiées. Mesure sur 1 million de colonnes : 301 Mo → 86 Mo (tuples et chaînes
  partagées) → ≈ 24 Mo (colonnaire). Écartées : une requête par schéma (trop longue pour l'utilisateur) ; charger moins de schémas (mise
  de côté, option 3). Le gain réel est à lire dans « État du catalogue… » (B42).
- **D-91** — 2026-12-03 — **Statistiques d'une jointure aux colonnes homonymes** (signalement de l'utilisateur) : les statistiques d'un
  résultat étaient refusées (« noms de colonnes en double ») car les colonnes se désignent par leur nom. Désormais les homonymes sont
  renommés `nom`, `nom_2`… et la table dérivée reçoit la liste de ces noms (`AS q ("a", "a_2")`, syntaxe Vertica d'alias de colonnes) ;
  le SQL de l'utilisateur n'est pas modifié. À confirmer sur un Vertica réel (B43).
- **D-92** — 2026-12-03 — **Colonnes chargées par schéma ouvert** (demande de l'utilisateur : catalogue trop gros pour charger toutes les
  colonnes de tous les schémas) : le chargement des colonnes de tout le catalogue (arrière-plan) est supprimé. Ouvrir un schéma lance la
  lecture de ses colonnes côté serveur ; une actualisation complète ou l'expiration relit les objets et les colonnes **des seuls schémas
  déjà chargés**. Le statut donne `columnsSchemas` (menu « État du catalogue ») et l'arbre affiche un voyant à côté de ces schémas. Effet
  assumé : la recherche de colonnes « dans tous les schémas » ne porte que sur les schémas chargés. Remplace le chargement global de D-69/D-70.
- **D-93** — 2026-12-03 — **Taille d'une table par `SELECT COUNT(*)`, automatique** (demande de l'utilisateur : bien plus rapide que les projections) :
  le nombre de lignes se lit par `SELECT COUNT(*) FROM "schéma"."table"` (identifiants quotés, délai 120 s) et non plus par
  `v_monitor.projection_storage`. Il part **automatiquement** à l'ouverture de la fiche de l'aperçu (tables seulement) et de la boîte de
  confirmation du mode complet ; les boutons « Estimer le nombre de lignes » et « Estimer la taille » sont retirés, ainsi que le « ≈ ».
  Remplace D-70 (3) et D-71. La route `/stats/estimate` et le champ `estimatedRows` gardent leur nom (valeur désormais exacte).
- **D-94** — 2026-12-04 — **Aligner package.json sur le registre npm interne** (demande de l'utilisateur : « no candidates found » avec son
  registre, qui n'a pas toutes les versions demandées) : `tools/aligner_package_json.py` interroge le registre **par Yarn**
  (`jlpm npm info`, avec la configuration et les certificats du poste), signale les plages sans version disponible et propose la plus proche,
  puis écrit au besoin une **copie** (`--ecrire`), jamais le `package.json` du dépôt. Le script n'a aucun accès réseau propre : le garde-fou
  `test_aucun_reseau.py` reste inchangé (aucune exception ajoutée). Les copies alignées restent **locales** : la CI et les autres postes
  gardent `package.json` et `yarn.lock` tels que publiés.
- **D-95** — 2026-12-06 — **Double build : wheel et conda dans le même dépôt** (demande de l'utilisateur) : une seule source de métadonnées,
  `pyproject.toml` (dépendances, `[build-system]`, hook) et `package.json` (version). Le wheel se construit par `make wheel`
  (`python -m build --wheel --no-isolation`) ; le paquet conda par `make package` (`conda-recipe/meta.yaml`, `conda build`, `conda index`).
  Les deux chemins partagent la purge du frontend local (`labextension/`, `_version.py`), qui évite un frontend périmé. Les bornes de
  version sont **identiques** dans `pyproject.toml` et dans `requirements` de la recette (majeure quand le projet suit semver, mineure pour
  les 0.x) : `tests/test_double_build.py` vérifie l'égalité des dépendances, de la version et des outils de build. Une seule commande pip
  reste dans la recette (`--no-deps --no-build-isolation`). Ajouts : `jupyter-builder` (exigé par le `[build-system]`, absent de la recette
  jusqu'ici) et `python-build` (wheel). `vertica-python` passe à `<2` et `hatch-jupyter-builder` à `<0.11` dans `pyproject.toml`. La
  recette du dépôt de développement est la source ; la copie externe (0.6.1) se synchronise par la procédure de son `AGENTS.md`.
- **D-96** — 2026-12-08 — **Python 3.12 minimum** (décision de l'utilisateur) : `requires-python` passe à `>=3.12`, comme la
  recette conda et `environment.yml` qui l'exigeaient déjà. Retirés : le classifier 3.11, le prérequis « 3.11 ou plus » de
  `docs/installation.md` et de la note de release, et le job de test CI en 3.11 (passé en 3.12). `mypy` est désormais
  configuré en `python_version = "3.12"`, ce qui lève l'erreur de stubs numpy relevée avec 3.11. Les autres
  environnements (wheel « tout compris » en 3.14) ne changent pas.
- **D-97** — 2026-12-08 — **Build conda de référence, wheel conservé** (demande de l'utilisateur) : chaque release publie le
  paquet conda (`conda-recipe/`, construit et testé dans un environnement conda vierge par `release.yml`) **et** les wheels
  (extension seule et « tout compris »), avec `SHA256SUMS.txt`. `environment.yml` fige `conda` 26.9.4, `conda-build` 25.11.1 et
  `python` < 3.14 : ce sont les versions avec lesquelles le build a réussi ; une version plus récente de `conda` échouait
  (`No module named 'conda'` pendant la transaction de build, conda-pypi). Le build `make wheel` et `make package` restent
  disponibles en local.
- **D-98** — 2026-12-11 — **Filtre de l'arbre : portée *Schémas* et schéma limité** (demande de l'utilisateur) : avec la portée *Schémas*, le
  texte saisi ne filtre que la liste des schémas, leur contenu reste entier et rien ne s'ouvre de lui-même ; quand le filtre est limité à
  un schéma (clic droit), seul ce schéma est affiché dans la liste, **même sans texte saisi**. Modifie EXG-L3-05 et EXG-L3-11 ;
  CA-L3-21 et CA-L3-22 ajoutés.
- **D-99** — 2026-12-11 — **Filtre de l'arbre : un niveau n'est filtré que si son type est dans la portée** (suite de D-98, demande de
  l'utilisateur) : avec les portées *Tables* ou *Vues*, les colonnes d'une table ouverte ne sont plus masquées par le texte saisi, et
  les tables ne s'ouvrent pas d'elles-mêmes ; seule la portée *Colonnes* filtre les colonnes. Complète EXG-L3-05 ; CA-L3-23 ajouté.
- **D-100** — 2026-12-11 — **Schémas épinglés, en remplacement de « Limiter le filtre à ce schéma »** (demande de l'utilisateur ; remplace D-52 et
  D-53, et réintroduit une notion d'épingle que D-49 avait retirée sous une autre forme) : l'action de menu contextuel « Épingler ce schéma »
  (commande `vertica-explorer:pin-schema`, bascule « Désépingler ») fait remonter le schéma dans une section « Épinglés » en tête de liste ;
  le sélecteur de périmètre sous la recherche choisit *Tous les schémas* ou *Schémas épinglés (n)*. Hypothèses retenues : épingles
  **propres à chaque connexion** et mémorisées dans les **réglages utilisateur** (`pinnedSchemas`, communs à tous les espaces de travail, modifiables à la main ou préremplis par `overrides.json`), plusieurs schémas épinglables,
  ordre de la liste, retour automatique à *Tous* quand la dernière épingle est retirée, recherche de colonnes serveur schéma par schéma
  (plafond 200 au total). Modifie EXG-L3-05, 11 à 14 ; CA-L3-13, 14, 16, 17 et 22 réécrits ; D-98 (« schéma limité ») est caduc pour
  la partie limitation.
- **D-101** — 2026-12-11 — **Kerberos, dépendance du paquet conda** (demande de l'utilisateur : Kerberos devient la seule méthode d'authentification) :
  `pykerberos` (module `kerberos`) et `krb5` (GSSAPI, `kinit`, `klist`) rejoignent `requirements.run` de `conda-recipe/meta.yaml` ; ils restent
  hors de `pyproject.toml` (natifs, compilation par pip) et sont exemptés dans `tests/test_double_build.py`. Une installation conda n'a plus à les
  ajouter à la main. **Non fait à ce stade** : le retrait de LDAP et de la négociation (lot 14) ; le code et les specs gardent LDAP.
- **D-102** — 2026-12-11 — **Kerberos en première intention, LDAP en secours** (demande de l'utilisateur, suite de D-101) : `methods_for` renvoie
  Kerberos puis LDAP pour toute réponse de la sonde (Kerberos, mot de passe, inconnu), au lieu d'une seule méthode selon la sonde. Les règles
  d'échec ne changent pas (un seul essai par méthode ; mot de passe refusé par `kinit` ou LDAP = arrêt). `aucune` et OAuth sont inchangés.
  Modifie EXG-L14-04 et CA-L14-01. La sonde reste : elle alimente l'indication de la boîte et distingue « aucune » et OAuth.
- **D-103** — 2026-12-11 — **« Changer de dossier… » ne s'empile plus** (bug signalé par l'utilisateur) : JupyterLab met les boîtes de dialogue en
  file d'attente, donc le sélecteur de dossiers lancé depuis la boîte « Enregistrer sous » ne s'affichait qu'après la fermeture de celle-ci, et
  chaque clic en ajoutait un. La boîte se ferme maintenant à ce clic (un seul envoi), le sélecteur s'ouvre, puis la boîte revient avec le nom
  et le dossier choisi. Modifie EXG-L12-03 ; CA-L12-13 ajouté.
- **D-104** — 2026-12-11 — **Icône d'attente pendant l'actualisation d'un schéma** (demande de l'utilisateur) : le voyant vert du cache est remplacé par une
  petite icône tournante tant que « Actualiser ce schéma » travaille. Au passage, la règle CSS du spinner portait un autre nom de classe que celui
  du code (`jp-vertica-explorer-spinner` / `jp-VerticaExplorer-spinner`) : les spinners existants (arbre, aperçu, requêtes) n'étaient pas stylés ;
  corrigé. Complète EXG-L21-06 ; EXG-L21-07 et CA-L21-07 ajoutés.
- **D-105** — 2026-12-11 — **Colonnes de l'auto-complétion écrites avec leur origine** (demande de l'utilisateur) : quand la colonne est proposée sans
  qualificatif saisi, le texte inséré est `alias.colonne` si la table a un alias dans la requête, sinon `schéma.table.colonne` (schéma écrit dans la
  requête, sinon celui où la table a été trouvée, sinon le schéma par défaut). Le libellé affiché reste le nom de la colonne ; la déduplication tient
  compte du texte inséré. Complète EXG-L8-12 ; CA-L8-20 ajouté.
- **D-106** — 2026-12-11 — **Alias automatique à l'ajout d'une table** (évolution E-01) : l'auto-complétion écrit un alias court après toute table ajoutée
  (FROM, JOIN, `schéma.`, `SELECT * FROM`), calculé par `makeAlias` (déjà utilisé pour les jointures) avec les noms et alias de la requête comme
  noms pris. `makeAlias` coupe désormais les mots sur toute ponctuation ou espace et retire les accents (`Mes Données` → `md`). Complète
  EXG-L13-13 ; EXG-L13-19 et CA-L13-21 ajoutés.
- **D-107** — 2026-12-11 — **Titre de l'onglet SQL = nom du fichier** (évolution E-03, précisions de l'utilisateur) : l'onglet prend le nom du fichier
  enregistré ou chargé, sans `.sql` ; un numéro `(2)`, `(3)`… évite deux onglets au même titre. Seul le **titre** est concerné, il n'est pas conservé
  après un redémarrage. `pickSqlText` renvoie désormais le texte **et** le chemin. Complète EXG-L9-01 et EXG-L11-10 ; EXG-L9-13 et CA-L9-12 ajoutés.
- **D-108** — 2026-12-11 — **Exécution en masse de requêtes SQL** (évolution E-02, précisions de l'utilisateur) : « Tout exécuter » et une sélection de
  plusieurs requêtes les lancent l'une après l'autre ; **arrêt à la première erreur** ; avec plusieurs SELECT, **le dernier est affiché**. Le serveur
  reste à une instruction par appel (EXG-L8-02), l'enchaînement est fait côté interface (`SqlController.runMany`). Hypothèses : ~~chaque écriture
  demande sa confirmation~~ (remplacé par D-110 : une seule confirmation globale) ; une annulation arrête la suite ; l'historique reçoit chaque requête lancée. Remplace le refus
  d'une sélection multiple (EXG-L11-09) ; EXG-L8-13 et CA-L8-21 ajoutés.
- **D-109** — 2026-12-11 — **Aperçu d'une table par Ctrl + clic dans l'éditeur SQL** (évolution E-04, précisions de l'utilisateur) : Ctrl (ou Cmd) + clic sur
  un nom de table, de vue ou un alias ouvre l'aperçu existant, suivant le schéma de la table ; nom inconnu : rien ; survol avec Ctrl : nom souligné
  et curseur « main » (seulement pour un nom reconnu). Règles de reconnaissance dans EXG-L8-14 (`resolveTableAt`, `src/sql/table-link.ts`) : elles
  réutilisent le catalogue et la recherche de l'auto-complétion, sans appel supplémentaire au serveur hors cache. Complète le lot 6 ; EXG-L8-14 et
  CA-L8-22 ajoutés.
- **D-110** — 2026-12-11 — **Exécution en masse : une seule confirmation d'écriture, au début** (précision de l'utilisateur, remplace l'hypothèse « chaque écriture
  demande sa confirmation » de D-108) : si le script contient au moins une modification (classement identique à EXG-L8-03, côté interface :
  `isWriteStatement`), une confirmation globale est demandée avant la première requête, avec le nombre de modifications ; elle vaut pour tout
  le script (`confirmWrite` envoyé à chaque requête), sans nouvelle demande en cours de route, pour pouvoir enchaîner des `INSERT`. Refusée :
  aucune requête n'est lancée. Un script de lectures ne demande rien. L'exécution d'une seule requête garde sa confirmation propre (EXG-L8-05).
- **D-111** — 2026-12-11 — **Export CSV contrôlé** (évolution E-05, propositions validées par l'utilisateur) : la boîte d'options ne s'ouvre **que si un risque est détecté** (retour à la ligne, caractère de contrôle, séparateur dans les données ; réglage `csvAsk` : `risk` / `always` / `never`). Solutions offertes : séparateur (avec proposition d'un séparateur absent des données), tout entre guillemets, traitement des retours à la ligne et caractères de contrôle (garder, supprimer, espace, `\n` littéral, code HTML, code URL), BOM UTF-8. Hors périmètre pour l'instant : neutralisation des formules, JSON Lignes/TSV. Même chemin pour l'aperçu, les statistiques et le résultat SQL (`ISaveOptions.csv`, `src/files/csv-export.ts`). Le format par défaut (EXG-L9-04) est inchangé. EXG-L9-14 et CA-L9-13 ajoutés.
- **D-112** — 2026-12-11 — **Section « Épinglés » répétée à l'ouverture du premier schéma épinglé** (retour R-01) : `visibleNodes` ne donnait la section qu'aux schémas, pas à leurs enfants ; `TreeView` comparait la section d'un nœud à celle du précédent, donc le deuxième schéma épinglé, précédé d'enfants sans section, recevait un second en-tête. Les enfants héritent désormais de la section de leur schéma. CA-L3-24 ajouté.
- **D-113** — 2026-12-12 — **Lot 22 : alignement de l'authentification Kerberos avec l'extension SMB** (propositions validées par l'utilisateur ; copie synchronisée choisie plutôt qu'un paquet partagé). (1) **Login contrôlé** avant la sonde et `kinit` : un login `-X` était lu par `kinit` comme une option (EXG-L22-01). (2) **Clés de cause communes** (`causes.py`, anglais) : `account_locked` s'ajoute, et il **arrête** comme un mot de passe refusé (un autre essai avec le même mot de passe n'aiderait pas et pourrait aggraver un verrouillage) ; l'erreur `AUTH_UNAVAILABLE` dit chaque raison en clair, `detail` garde les clés. L'ancienne raison `no_module` devient `no_library`. (3) **Renouvellement** par `kinit -R` sous 20 % de la durée de vie, **seulement pour le ticket du login demandé** (jamais celui d'un autre principal) ; un ticket sain remet l'indicateur d'échec à zéro (l'extension SMB le gardait jusqu'à la prochaine connexion, corrigé là aussi, lot 15). (4) **État du ticket** : route légère `kerberos-ticket` (ni sonde ni connexion) relue chaque minute par le panneau, et ligne d'état avec « Se connecter » ; **pas d'ouverture automatique de la boîte** quand le ticket n'est plus renouvelable (SMB le fait ; ici une boîte modale en plein travail SQL serait trop intrusive, la session ouverte continue de fonctionner). (5) Variable de délai commune `KERBEROS_KINIT_TIMEOUT_SECONDS`, ancien nom `VEXP_KINIT_TIMEOUT_SECONDS` encore lu. (6) Noms de champs JSON : camelCase dans les deux extensions (l'extension SMB a repris le choix de celle-ci, D-59 côté SMB). Voir `docs/kerberos-commun.md`.
- **D-114** — 2026-12-12 — **Lot 23 : interface alignée sur l'extension SMB** (points validés par l'utilisateur). Côté Vertica, l'état du ticket sous la connexion, le bouton « Se connecter » et le menu « ⋯ » sont déjà la référence : seule la description des préférences devient bilingue. L'extension SMB prend le nom affiché « NAS » (D-60 de son dépôt). Voir `docs/kerberos-commun.md` § 7. **Correction** : le scénario manuel du lot 22 portait le numéro B45, déjà pris ; il devient B50.
- **D-115** — 2026-12-12 — **Droits sur les schémas** (évolution E-06) : `SQL_LOAD_SCHEMAS` lit aussi `HAS_SCHEMA_PRIVILEGE(CURRENT_USER(), schema_name, 'USAGE')` et `'CREATE'` : **aucune requête de catalogue de plus** (contrainte de l'utilisateur). `GET /schemas` renvoie `access` (`write` = `CREATE`, `read` = `USAGE` seul, `none`). L'arbre marque d'un cadenas les schémas en lecture seule ou sans accès ; le sélecteur de périmètre reçoit « Schémas en écriture (n) », qui réutilise le mécanisme des épingles (liste et recherche serveur limitées à ces schémas). Hypothèses : « écriture » = droit de créer dans le schéma, pas un droit sur chaque table existante ; droits par table (`HAS_TABLE_PRIVILEGE`) non lus. À vérifier sur le Vertica réel : types retournés et rôles non activés. EXG-L2-12, EXG-L3-17, CA-L2-20 et CA-L3-25 ajoutés.
- **D-116** — 2026-12-12 — **`HAS_SCHEMA_PRIVILEGE` n'existe pas dans Vertica 25.4** (correction de D-115, observée sur le Vertica réel `25.4.0-0`) : `QueryError` « Function HAS_SCHEMA_PRIVILEGE(varchar, varchar, unknown) does not exist » (SQLSTATE 42883, erreur 3457) au chargement des schémas. Le catalogue (`\df *privilege*`) ne contient que `has_table_privilege` et `has_role`. Essais refusés : `HAS_SCHEMA_PRIVILEGE` avec 2, 3 arguments, avec ou sans `CAST` ; `HAS_ROLE(colonne)` (erreur 6809, réservé à des constantes et à la clause SELECT). **Correction retenue** : `SQL_LOAD_SCHEMAS` reste une seule requête, sans CTE (le test CA-L2-14 n'accepte que `v_catalog`) ; `can_use` et `can_create` valent vrai si l'utilisateur est propriétaire du schéma, superutilisateur (`v_catalog.users.is_super_user`), ou si une ligne de `v_catalog.grants` (`object_type = 'SCHEMA'`, `PUBLIC`, l'utilisateur, ou un rôle de `v_catalog.users.all_roles`) porte `USAGE` ou `CREATE`. Vérifié sur Vertica 25.4 : `dbadmin` (superutilisateur) voit tous les schémas en `t` ; `bob` (rôle `ti_reader`, simulé par remplacement de `CURRENT_USER()`) voit `analytics` en lecture seule (`USAGE` via `ti_reader`) et `public` en lecture (`USAGE` via `PUBLIC`), sans `CREATE`. Limite : `all_roles` ne sépare pas les rôles directs des rôles indirects ; une connexion réelle en utilisateur non privilégié reste à faire (`bob` demande un mot de passe). Droits par table : toujours non lus.
- **D-117** — 2026-12-12 — **Lot 24 : boîte de connexion simple, sans consigne de terminal.** Retour de l'utilisateur après la v0.7.9 : la boîte avait une ligne d'état du ticket, le mode d'authentification, une consigne sur le secret et une emphase du bouton « Se connecter », ce qui était trop pour ce qu'elle fait. Décision : elle ne garde que l'identifiant, le mot de passe, « Se connecter » et « Annuler », plus l'avertissement de connexion non chiffrée. Le message sans ticket n'évoque plus de terminal (le bouton « Se connecter » du bandeau suffit). EXG-L14-11 (mise en avant de « Se connecter ») est remplacée par `specs/lot-24-boite-connexion.md`. Miroir de D-61 côté extension NAS.
- **D-118** — 2026-12-12 — **Droits sur les schémas : crayon gris au lieu du cadenas** (demande de l'utilisateur : beaucoup de schémas sont en lecture seule) : le cadenas des schémas en lecture seule ou sans accès (D-115) est retiré ; les schémas où l'on peut écrire (`access = write`) reçoivent un petit crayon gris (✎) **devant** leur nom. Aucune marque pour `read` et `none` (la différence entre ces deux états n'est donc plus visible dans la liste). Le périmètre « Schémas en écriture » est inchangé. Modifie EXG-L3-17 et CA-L3-25.
- **D-119** — 2026-12-12 — **Boîte d'authentification ouverte automatiquement** (évolution E-07, demande de l'utilisateur) : si l'ouverture d'une connexion échoue en `AUTH_FAILED`, la boîte de connexion Kerberos s'ouvre d'elle-même (une fois par tentative, rouverte seulement après une authentification réussie suivie d'un nouvel échec). Réussie : l'arbre est relu et l'état du ticket aussi ; annulée : l'erreur reste avec ses boutons. Limité à l'arbre ; l'éditeur SQL, l'aperçu et les statistiques gardent leur propre invite. EXG-L3-18 et CA-L3-26 ajoutés.
- **D-120** — 2026-12-15 — **Lot 25 : arbre et visuel** (passe de revue de l'utilisateur, points 1 à 5 et 20) : crayon ✎ à droite du nom du schéma ; lignes de l'arbre bornées à la largeur du panneau (pas de défilement horizontal, nom abrégé, type réduit d'abord, nom complet au survol) ; icône de colonne à trois points verticaux ; ticket Kerberos sain réduit à un point dont le survol donne la durée restante (la ligne de texte et « Se connecter » restent pour un ticket qui expire, absent ou non renouvelable) ; une vue n'est plus comptée à l'ouverture, un bouton « Compter » le fait à la demande (compter exécute la vue) ; réglage `hideSystemSchemas` supprimé : les schémas système sont toujours masqués (l'API serveur garde `includeSystem`, jamais demandé par le client).
- **D-121** — 2026-12-15 — **Lot 26 : glisser-déposer et raccourcis du double-clic** (passe de revue, points 6, 7, 8, 16, 17, 18) : les lignes schéma/table/vue/colonne sont `draggable` et déposent le texte de « Insérer » (`dataTransfer` `text/plain`), la sélection entière séparée par des virgules si la ligne glissée en fait partie ; le double-clic insère ou copie le nom de tout objet (`doubleClickAction` = `insert` par défaut ou `copy`, `preview` supprimé et lu comme `insert`) ; Alt + double-clic sur une table ou vue = aperçu, Ctrl/Cmd + Alt + double-clic = insertion dans l'éditeur SQL (active, sinon dernière ouverte). Remplace EXG-L4-04 (D-88 : aperçu par défaut).
- **D-122** — 2026-12-15 — **Lot 27 : auto-complétion** (revue, points 13, 14, 15) : le filtre client des tables passe de « commence par » à « contient » (le serveur filtrait déjà par sous-chaîne), le classement garde les préfixes d'abord grâce à `matchName` ; sélecteur « Suggestions » par fenêtre SQL (tous / épinglés / un schéma, état du widget, non persistant) qui limite tables, vues et schémas ; `schemaRank` : schémas déjà écrits dans la requête, puis schéma par défaut, puis les autres. Schémas système : déjà exclus de la liste servie à l'auto-complétion (`includeSystem` à faux).
- **D-123** — 2026-12-15 — **Lot 28 : code VerticaPy dans le notebook** (revue, points 9 et 10) : deux entrées du menu contextuel des tables et vues, « Insérer comme code VerticaPy » (`vdf = vp.vDataFrame("schéma.table")`) et « Insérer en magic SQL » (`%%sql` + `SELECT … LIMIT <limite par défaut>`). Le code est produit par l'extension (`src/actions/verticapy.ts`), sans dépendre de VerticaPy. Deux cellules (la magic de cellule exige sa propre cellule) ; seules les cellules au-dessus de la cellule active sont lues pour ne pas répéter l'import (alias respecté), le `%load_ext verticapy.sql` ni la connexion (le dernier `connect` fait foi). La connexion écrite est le nom de la connexion active, c'est-à-dire la section du fichier de connexions VerticaPy.
- **D-124** — 2026-12-15 — **Lot 29 : plafonds annoncés, réglages simplifiés, langue** (revue, points 12, 19, 21 à 24) : `/health` annonce `limits` (aperçu, éditeur SQL, échantillon de statistiques) ; le navigateur retient le plus bas du plafond du serveur et de celui des réglages (`src/server-limits.ts`) et l'interface montre la valeur réelle. Plafonds par défaut à 100 000 lignes (aperçu et éditeur SQL, serveur et réglages), lignes affichées par défaut à 1 000 pour les deux ; stats inchangées. Le BOM UTF-8 est supprimé partout (réglage `csvBom`, case de la boîte, option de `buildCsv`) et le réglage `selectInsertTemplate` aussi (le SELECT est inséré brut ; la magic SQL passe par le lot 28). Le menu « ⋯ » porte le choix de langue (écrit le réglage `language`) et reste ouvrable sans connexion. Le réglage `hideSystemSchemas` avait déjà été retiré au lot 25. Les valeurs par défaut sont citées dans les descriptions des réglages.
- **D-125** — 2026-12-15 — **Lot 30 : aides refondues** (revue, point 11) : chaque aide = 5 à 6 lignes essentielles + une seule section repliée « En savoir plus » (fin de la règle « exactement 3 points », CA-L0-15 mis à jour) ; textes validés avec l'utilisateur, alignés sur les lots 25 à 29 ; la partie « fichiers » de l'aide SQL disparaît ; l'ancien ordre des lignes, la bascule Aperçu | Statistiques et la fiche ne sont plus décrits.
- **D-126** — 2026-12-15 — **Lot 31 : charger un fichier local dans Vertica** (demande de l'utilisateur ; Parquet sans bibliothèque, plafond de 100 Mo validés). Un seul `COPY … FROM STDIN` en flux (`cursor.copy`, blocs de 128 Ko) : pas d'insertions ligne à ligne (que Vertica traite mal), pas de fichier entier en mémoire, pas de `FROM LOCAL` (qui suppose un client Vertica). Compromis : un seul COPY dans la session d'écriture, `REJECTMAX` borné (100 par défaut ; 0 = `ABORT ON ERROR`), taille ≤ 100 Mo (`VEXP_LOAD_MAX_BYTES`), une exécution à la fois par connexion, annulable (fermer la session annule la transaction), confirmation obligatoire avec le SQL affiché (dans la boîte elle-même : pas de boîte imbriquée, à cause de la file de dialogues Lumino). Types devinés **côté serveur Jupyter** sur 20 000 lignes (`INFER_TABLE_DDL` lit des fichiers des nœuds Vertica, inutilisable ici) avec repli sur VARCHAR au moindre doute et marge (NUMERIC +3 chiffres, VARCHAR ×2 en octets). `NO ESCAPE` : l'antislash est une donnée en CSV. `CREATE TABLE` est validé implicitement par Vertica : si le COPY échoue, la table créée est supprimée (best effort ; une annulation qui ferme la session peut laisser la table vide). Chemin du fichier relatif à la racine de Jupyter, résolu par le gestionnaire de contenu ; hors racine, lien symbolique sortant et éléments masqués refusés (`is_hidden` du gestionnaire est asynchrone : test des éléments commençant par un point). Parquet : pas de lecture locale (pas de `pyarrow`), donc ni aperçu ni types : chargement par `COPY … FROM STDIN PARQUET` dans une table existante ; **à valider sur le Vertica réel** (B64), à abandonner si refusé. Autres points à valider sur Vertica réel : guillemets doublés avec `NO ESCAPE`, fin de ligne CRLF (`RECORD TERMINATOR`), compressions GZIP/BZIP sur STDIN. Seul module autorisé à construire du SQL d'écriture : `loadfile.py` (test RT-01 ajusté). `.zst` ajouté ensuite : voir D-127.
- **D-127** — 2026-12-15 — **Lot 31 : fichiers `.zst`** (demande de l'utilisateur). `zstandard` devient une dépendance du paquet (`pyproject.toml`, recette conda, `environment.yml`) : la bibliothèque standard ne sait pas décompresser zstd, or l'aperçu et les types sont devinés côté serveur Jupyter. Lecture en flux (`stream_reader`) pour l'analyse ; le chargement envoie le fichier tel quel avec le mot-clé `ZSTD` de `COPY` (à valider sur Vertica réel, B64). Import tardif du module.
- **D-128** — 2026-12-15 — **Lot 31 : Parquet abandonné** (demande de l'utilisateur ; pas de `pyarrow` disponible). Tout le chemin Parquet est retiré (détection, `COPY … PARQUET`, avertissement, mode « table existante » imposé) : un `.parquet` est refusé par le serveur et absent du sélecteur. Évolution notée en E-08 : il faudra une bibliothèque de lecture, comme `pyarrow` ou **DuckDB** (qui lit aussi le Parquet sans dépendance lourde), pour l'aperçu et les types.
- **D-129** — 2026-12-15 — **Avis du serveur Vertica mis sous silence** (demande de l'utilisateur : avis 3791, « vue sur une table qui n'existe pas », répétés dans les journaux). Le pilote, sans gestionnaire d'avis, émet chaque avis deux fois (`warnings.warn` et `connection.py` ligne 733, niveau WARNING) à chaque requête sur le catalogue. Toutes les connexions de l'extension reçoivent un `notice_handler` (`quiet_notices`, `connection_file.py`) qui renvoie l'avis au niveau DEBUG du journal `jupyterlab_vertica_explorer`. Aucun réglage : les erreurs, elles, ne sont pas touchées. Ne couvre que les connexions ouvertes par l'extension (pas celles de VerticaPy dans les notebooks) ; un avis reçu pendant l'ouverture même de la connexion reste émis par le pilote.
- **D-130** — 2026-12-15 — **Erreurs applicatives sans trace dans les journaux** (demande de l'utilisateur : ticket Kerberos absent au premier lancement, `authGSSClientStep` / GSS error, trace complète dans le journal alors que la fenêtre de connexion s'ouvre normalement). Cause : `ExplorerError` n'étant pas une `HTTPError`, Tornado la journalisait comme « Uncaught exception » avec sa trace. `ExplorerHandler.log_exception` écrit désormais une ligne (requête et code d'erreur, sans détail technique) : niveau INFO pour `AUTH_FAILED`, WARNING pour les autres codes ; la réponse HTTP (code, message, détail) est inchangée. Les exceptions inattendues gardent la trace complète.
- **D-131** — 2026-12-15 — **Lot 31 retiré : plus de chargement de données dans l'extension** (contre-ordre de l'utilisateur : « ça fera partie d'un autre périmètre », CSV comme Parquet). Supprimés : `loadfile.py`, les routes `POST /load/analyze` et `POST /load`, `LoadJob` et le chargement en flux de l'exécuteur, le plafond `VEXP_LOAD_MAX_BYTES` (et `loadMaxBytes` dans `/health`), la boîte et la commande « Charger un fichier… », les libellés, le CSS et les tests ; la dépendance `zstandard` (D-127) disparaît du paquet ; l'exception RT-02 de D-126 et celle du test RT-01 sont retirées. Les décisions D-126 à D-128 restent comme historique. Les releases 0.8.0 et 0.8.1 contiennent encore cette fonction : elle disparaît à la prochaine version. Évolution E-08.
- **D-132** — 2026-12-15 — **Lot 32 : arbre fluide sur les grands schémas** (retour de l'utilisateur : schéma de plus de 3 500 vues, lenteur à l'ouverture et gel complet de l'interface à la recherche). Cause : toutes les lignes visibles étaient dessinées (milliers de lignes, deux icônes chacune), à chaque frappe de la recherche, et le modèle reparcourait ses nœuds plusieurs fois par rendu. Corrections : fenêtrage de l'arbre au-delà de 150 lignes (`src/tree/window.ts`, espaceurs, hauteurs mesurées, ARIA et clavier conservés) ; `visibleNodes` mémorisé par version ; texte cherché et résultats de colonnes précalculés ; sélection testée par ensemble. Pas de bibliothèque de fenêtrage ajoutée. Non couvert : le serveur (catalogue) n'a pas été mesuré, ni le rendu réel dans le navigateur (B65).
- **D-133** — 2026-12-15 — **Langue : sous-menu du menu ⋯** (demande de l'utilisateur). Les trois choix (Auto, Français, English) ne sont plus trois lignes « Langue : … » à plat dans le menu du panneau : une entrée **« Langue ▸ »** ouvre un sous-menu en retrait qui les liste, avec le choix courant marqué (`menuitemradio`). `MoreMenu` accepte des entrées à `children` (sous-menu, `aria-haspopup`, `aria-expanded`) ; le réglage `language` est inchangé.
- **D-134** — 2026-12-15 — **Petits ajustements de l'utilisateur** : (1) le raccourci **Ctrl (Cmd) + Alt + double-clic** (insertion dans l'éditeur SQL) est retiré : le double-clic simple insère déjà dans la cible active, et glisser-déposer reste possible ; `insertInSql`, `resolveSql`, les libellés `notifyInsertedSql` / `notifyNoSql` et la touche Ctrl des modificateurs de double-clic disparaissent (annule EXG-L26-03 pour sa partie Ctrl + Alt). (2) **Aides** : chaque ligne commence par son **sujet en gras** (`**sujet**`) et s'affiche en **puces** (le fond et le trait d'accent restent) ; `code` s'affiche en police de code ; le texte reste du texte, lu par `formatHelpLine` (jamais de HTML). Les huit aides (FR et EN) sont réécrites avec cette forme.
- **D-135** — 2026-12-15 — **Pastille Kerberos à côté de la connexion** (demande de l'utilisateur : ne plus la mélanger avec l'état du catalogue). La pastille (vert : ticket sain, durée restante au survol ; orange ou rouge : voir le message) est dans la ligne de la connexion, à droite du sélecteur ; sous la connexion il ne reste que le message avec « Se connecter » quand le ticket est absent, expiré ou proche de l'expiration. Les deux autres demandes du même message (filtre sur le schéma courant, harmonisation des deux sélecteurs de filtre, ligne d'état du catalogue raccourcie) attendent une proposition validée.
- **D-136** — 2026-12-15 — **Panneau : filtres harmonisés, schéma courant, statut du catalogue court** (propositions validées par l'utilisateur ; option B). (1) « Filtrer sur » et « Chercher » (type : Tout, Table, Vue, Schéma, Colonne) ont la même présentation, libellé à gauche et liste à droite. (2) Nouveau périmètre « Schéma courant » : le schéma du nœud sélectionné, qui suit la sélection, avec repli sur le dernier schéma retenu quand la sélection est effacée ; il limite aussi la recherche serveur (comme les périmètres épinglés et écriture) et masque la section « Épinglés ». (3) Ligne du catalogue : « Catalogue » + icône (✓, ⟳, ○, ⚠) + heure HH:MM, phrase complète au survol et en `aria-label`, clic = état détaillé ; le point animé de chargement est retiré. Le message « Catalogue à jour · chargé à … » disparaît.
- **D-137** — 2026-12-16 — **Chargement CSV rétabli depuis le menu ⋯, code des vues, statut du catalogue** (demandes de l'utilisateur). (1) Le lot 31 est **rétabli** (annule D-131 ; D-126, D-127 et D-128 valent de nouveau : CSV compressé `gz`/`bz2`/`zst`, **sans Parquet**, `zstandard` redevient une dépendance, exception RT-01/RT-02 de `loadfile.py`) mais l'entrée change : **uniquement** le menu « ⋯ » (« Charger un fichier CSV… »), plus de menu contextuel ni de palette. La boîte propose la liste des schémas en écriture, **épinglés d'abord** (`TreeModel.loadTargetSchemas`), et le nom de la table. (2) Bouton « Code » dans l'aperçu d'une vue : définition lue dans `v_catalog.views` (`GET /objects/definition`), préfixée de `CREATE OR REPLACE VIEW` si le texte stocké n'en a pas ; à valider sur Vertica réel (droits, contenu de `view_definition`). (3) Le statut `objets` du catalogue (schémas, tables, vues chargés, colonnes en cours) n'affichait qu'un chargement sans fin au démarrage : icône ◐ fixe et phrase « les colonnes se chargent en arrière-plan ».
- **D-138** — 2026-12-16 — **Langues allemande, espagnole, italienne** (demande de l'utilisateur). Dictionnaires complets `src/labels.de.ts`, `labels.es.ts`, `labels.it.ts` (mêmes clés que le français, vérifié par test), réglage `language` étendu, sous-menu du menu « ⋯ ». `auto` : français, allemand, espagnol ou italien si JupyterLab l'est, anglais sinon. Messages du serveur : pas de traduction dédiée, le serveur répond en anglais pour ces trois langues (`NON_FRENCH_LANGUAGES`) ; l'aide et les libellés ont été traduits par l'assistant et **n'ont pas été relus par un locuteur natif**.
- **D-139** — 2026-12-16 — **Clic sur un résultat de recherche : se placer dans l'arbre** (retour de l'utilisateur : le clic annulait le filtre sans montrer l'élément). `reveal` annulait déjà le filtre, dépliait le schéma et sélectionnait la ligne, mais l'arbre ne la faisait pas défiler à l'écran (le focus était perdu avec la liste) et un schéma hors du périmètre choisi (épinglés, écriture, courant) restait invisible. Désormais : le périmètre revient à « tous » si le schéma en est exclu, la ligne devient la seule sélection et l'arbre la centre à l'écran (`revealTick`, aussi avec le fenêtrage). Même comportement pour les résultats de colonnes (la table qui les porte est atteinte). Scénario B70.
