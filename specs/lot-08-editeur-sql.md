# Lot 8 — Éditeur SQL

- **Statut** : code livré ; CA-L8-07 et CA-L8-09 à valider sur Vertica réel
- **MVP** : non
- **Dépend de** : lots 1, 2, 3, 6 et 7
- **Règles transverses applicables** : RT-01 (avec l'exception ci-dessous), RT-02 (exception ci-dessous), RT-03, RT-05, RT-07, RT-08, RT-12, RT-13, RT-15, RT-17

## Objectif

L'utilisateur ouvre un onglet pour écrire une requête SQL avec auto-complétion (mots-clés, schémas, tables, vues et
colonnes de la base), l'exécute, voit le résultat dans un tableau comme l'aperçu, et peut basculer vers les
statistiques de ce résultat.

## Périmètre

### Inclus
- Commande « Nouvelle requête SQL » (palette, bouton du panneau, menu contextuel d'une table ou vue qui pré-remplit
  un `SELECT`) ; un onglet par requête dans la zone principale.
- Routes `POST /sql/run` et `POST /sql/stats`.
- Éditeur avec coloration SQL et auto-complétion ; exécution de la sélection ou de tout le texte.
- Résultat en tableau (même composant que l'aperçu) ; bascule Résultat ⇄ Statistiques dans le même onglet.
- Requêtes de modification **avec confirmation explicite** à chaque exécution (décision de l'utilisateur, D-45).

### Exclus
- Plusieurs instructions dans une exécution (script) ; un seul onglet de résultat par exécution. *(Plusieurs requêtes dans l'éditeur, une
  par exécution : livré au lot 11.)*
- Enregistrement des requêtes dans des fichiers, historique, export du résultat *(livrés au lot 9)*, paramètres de requête.
- Transactions manuelles (`BEGIN`/`COMMIT` saisis par l'utilisateur) : chaque requête de modification est validée
  (`COMMIT`) seule si elle réussit, annulée sinon.

## Exception aux règles transverses (D-45)

- **RT-02** : les routes de ce lot acceptent du SQL saisi par l'utilisateur ; c'est leur objet. Le navigateur n'y
  ajoute jamais de fragment construit par l'extension, et les identifiants des autres routes restent revalidés.
- **RT-01** : les **lectures** passent par la session en lecture seule habituelle (garantie portée par Vertica,
  CA-L1-06). Les **modifications** utilisent une **session d'écriture distincte**, ouverte seulement après
  confirmation explicite, jamais réutilisée pour une lecture ; l'administrateur peut les interdire
  (`VEXP_SQL_ALLOW_WRITE=0`).

## Exigences

- **EXG-L8-01** — `POST /sql/run` (`connection`, `sql`, `rows`, `timeoutSeconds`, `executionId`, `confirmWrite`) exécute la requête et renvoie `{executionId, kind, columns[{name,type}], rows, rowCount, limit, truncated, truncatedCells, elapsedMs, message}` ; `kind` vaut `read` ou `write`.
- **EXG-L8-02** — Une seule instruction par exécution : le texte est analysé en tenant compte des chaînes (`'…'`, `$$…$$`), des identifiants (`"…"`) et des commentaires (`--`, `/* */`) ; un `;` final est toléré, tout autre `;` donne `INVALID_REQUEST`, ainsi qu'un texte vide ou de plus de 100 000 caractères.
- **EXG-L8-03** — Classement : une requête est une **lecture** si son premier mot (hors commentaires et parenthèses ouvrantes) est `SELECT`, `WITH`, `EXPLAIN` ou `SHOW` ; sinon c'est une **modification**.
- **EXG-L8-04** — Lecture : exécutée sur la session en lecture seule ; au plus `rows` lignes (défaut `sqlDefaultRows` = 1 000, plafond `sqlMaxRows` = 10 000 : au-delà, `LIMIT_EXCEEDED` sans exécution) ; `truncated` vaut vrai s'il y avait davantage de lignes ; timeout et annulation comme l'aperçu (RT-05, RT-08).
- **EXG-L8-05** — Modification : sans `confirmWrite: true`, le serveur répond `CONFIRMATION_REQUIRED` (409) **sans rien exécuter** ; avec confirmation, elle s'exécute sur la session d'écriture, est validée (`COMMIT`) en cas de succès et annulée (`ROLLBACK`) sinon. Le nombre de lignes affectées ou un message d'achèvement est renvoyé (`message`). Si `VEXP_SQL_ALLOW_WRITE=0`, elle est refusée (`INVALID_REQUEST`, aucune session d'écriture ouverte).
- **EXG-L8-06** — La session d'écriture est distincte de la session de lecture, fermée à l'inactivité comme elle (EXG-L1-06), à la fermeture de la connexion, et jamais utilisée pour une lecture.
- **EXG-L8-07** — `POST /sql/stats` (`connection`, `sql`, `mode`, `sampleRows`, `confirm`, `timeoutSeconds`, `executionId`) calcule les statistiques du résultat d'une **lecture** `SELECT`/`WITH` en la réexécutant comme table dérivée (`FROM (<sql>) AS q`), avec les mêmes modes, limites, famille de types et réponse que `POST /stats` (EXG-L7-01 à 10). Les types sont ceux des colonnes du résultat. Une modification, `EXPLAIN` ou `SHOW` est refusé (`INVALID_REQUEST`).
- **EXG-L8-08** — Les valeurs sont sérialisées selon RT-12 (comme l'aperçu) ; aucun message d'erreur ne contient de secret (RT-03).
- **EXG-L8-09** — Interface : un onglet avec barre (connexion, nombre de lignes, « Exécuter » Ctrl/Cmd+Entrée mis en évidence par la couleur d'accent du thème, « Annuler »), éditeur, et zone de résultat. Si du texte est sélectionné, seule la sélection est exécutée. Le résultat s'affiche comme l'aperçu (tableau virtualisé, lignes, durée, indicateur de troncature). *(Le choix du texte lancé est remplacé par EXG-L11-08 : sélection, sinon requête sous le curseur, sinon la première.)*
- **EXG-L8-10** — Une bascule « Résultat | Statistiques » affiche l'un ou l'autre dans le même onglet ; les statistiques portent sur la dernière requête de **lecture** exécutée (et non sur le texte courant, qui peut avoir changé) et réutilisent l'affichage et les options du lot 7. Elles sont désactivées après une modification ou avant toute exécution.
- **EXG-L8-11** — Une requête de modification demande d'abord une confirmation (boîte de dialogue montrant l'instruction ; « Annuler » par défaut) ; refuser n'exécute rien.
- **EXG-L8-12** — Auto-complétion (Ctrl+Espace ou à la frappe) : mots-clés et fonctions courantes ; schémas ; après `schéma.` les tables et vues de ce schéma ; après `table.` ou `alias.` ou `schéma.table.` les colonnes (les alias sont lus dans les clauses `FROM` et `JOIN` du texte) ; au plus 100 propositions ; les noms sont insérés avec la règle `quoteIfNeeded`. Un échec de chargement n'affiche pas d'erreur bloquante : les mots-clés restent proposés.
- **EXG-L8-13** — Depuis le menu contextuel d'une table ou vue, « Requête SQL » ouvre un onglet pré-rempli avec `SELECT *` / `FROM "schéma"."objet"` / `LIMIT 100` ; fermer l'onglet détruit son brouillon (comme D-36).
- **EXG-L8-18** — Les statistiques d'un résultat dont plusieurs colonnes portent le même nom (jointure) ne sont plus refusées : les homonymes reçoivent des noms distincts (`id`, `id_2`, `id_3`…, casse ignorée), posés par une liste de noms de colonnes sur la table dérivée (`) AS q ("id", "id_2")`), sans réécrire le SQL de l'utilisateur.
- **EXG-L8-13** — **Exécution en masse** (E-02, D-108) : une **sélection de plusieurs requêtes** (« Exécuter », Ctrl+Entrée) et le bouton **« Tout exécuter »** (tout le texte de l'éditeur) lancent les requêtes **l'une après l'autre**, chacune par un appel `POST /sql/run` (une seule instruction par appel, EXG-L8-02). **Arrêt à la première erreur** : les suivantes ne partent pas (une annulation arrête aussi la suite). Chaque requête lancée entre dans l'historique. **Une seule confirmation globale** est demandée, **avant la première requête**, dès que l'une d'elles est une modification (la boîte rappelle le nombre de modifications et liste les requêtes) ; refusée, rien n'est lancé ; acceptée, plus aucune confirmation en cours d'exécution, ce qui permet d'enchaîner des `INSERT` (D-110). Le résultat affiché est celui du **dernier SELECT** (sinon celui de la dernière requête) ; une ligne indique « Requête i sur n en cours… », puis le bilan (« n requête(s) exécutée(s) », ou « Arrêt à la requête i sur n »). Une erreur souligne la requête fautive dans l'éditeur.
- **EXG-L8-14** — **Aperçu par Ctrl + clic** (E-04, D-109) : dans l'éditeur SQL, **Ctrl + clic (Cmd + clic sur Mac)** sur un nom de **table ou de vue**, ou sur un **alias**, ouvre l'aperçu existant (lot 6) de cette table, **dans son propre schéma** ; il n'y a ni déplacement du curseur ni sélection. Reconnaissance du nom : (1) `schéma.table` — le schéma et l'objet doivent exister dans le catalogue (casse et guillemets ignorés), c'est le nom saisi jusqu'au mot cliqué qui compte ; (2) un nom seul — un **alias** de la requête sous le curseur (renvoie sa table, avec le schéma écrit dans la requête), sinon une table de la requête sans alias, sinon une table du **schéma par défaut**, puis des autres schémas (recherche globale, comme l'auto-complétion) ; (3) **rien ne se passe** pour un nom inconnu, une colonne, un mot-clé, un schéma seul, une chaîne ou un commentaire. Tant que Ctrl (ou Cmd) est enfoncé, le nom reconnu sous la souris est **souligné** et le curseur devient une **main** ; seuls les noms reconnus sont soulignés.

## Contrat

`POST /sql/run`

```json
{"connection":"c","sql":"SELECT 1","rows":1000,"timeoutSeconds":30,"executionId":"sq…","confirmWrite":false}
→ {"executionId":"sq…","kind":"read","columns":[{"name":"?column?","type":"Integer"}],"rows":[[1]],"rowCount":1,"limit":1000,"truncated":false,"truncatedCells":[],"elapsedMs":8,"message":null}
```

Les `type` des colonnes d'un résultat viennent du **curseur** de Vertica (`Integer`, `Varchar`, `Numeric`, `Timestamp`… sans longueur ni précision), contrairement à l'aperçu d'un objet, dont les types viennent du catalogue (`int`, `varchar(80)`) ; ils suffisent à choisir la famille de métriques (rapport TI n°5, C9, D-51).

Erreur `CONFIRMATION_REQUIRED` (409) : `{"code":"CONFIRMATION_REQUIRED","message":"Cette requête modifie la base : confirmation requise.","detail":""}`.

`POST /sql/stats` : mêmes champs que `POST /stats`, `sql` remplaçant `schema`/`object`/`columns`.

Réglages : `sqlDefaultRows` (1 000), `sqlMaxRows` (100 000 depuis le lot 29, côté serveur `VEXP_SQL_MAX_ROWS`), `VEXP_SQL_ALLOW_WRITE` (défaut `1`).

## Critères d'acceptation

- **CA-L8-01** — Découpage, **jusqu'à l'exécution** (le garde-fou de l'exécuteur applique la même analyse lexicale, rapport TI n°5, C8) : `SELECT 1;` accepté ; `SELECT 1; SELECT 2` refusé ; un `;` dans `'a;b'`, `"a;b"`, `$$a;b$$`, `-- a;b` ou `/* a;b */` ne compte pas ; texte vide ou > 100 000 caractères refusé (EXG-L8-02).
- **CA-L8-02** — Classement : `select`, `  WITH x AS (…) SELECT …`, `(SELECT …)`, `EXPLAIN …`, `SHOW …`, précédés de commentaires, sont des lectures ; `INSERT`, `UPDATE`, `DELETE`, `CREATE`, `DROP`, `TRUNCATE`, `SET`, `COPY`, `CALL`… des modifications (EXG-L8-03).
- **CA-L8-03** — Une lecture renvoie colonnes, lignes sérialisées (NULL, décimaux, dates, RT-12), `kind: read` ; `rows` au-dessus du plafond est refusé sans exécution ; `truncated` est vrai quand il y a plus de lignes (EXG-L8-01, 04, 08).
- **CA-L8-04** — Une modification sans `confirmWrite` renvoie `CONFIRMATION_REQUIRED` (409) et **aucune requête n'est émise** ; avec `confirmWrite: true` elle s'exécute sur la session d'écriture et est validée ; une erreur SQL est annulée (`ROLLBACK`) (EXG-L8-05).
- **CA-L8-05** — Avec `VEXP_SQL_ALLOW_WRITE=0`, une modification confirmée est refusée et aucune session d'écriture n'est ouverte (EXG-L8-05).
- **CA-L8-06** — La session d'écriture est distincte de celle de lecture, n'ouvre pas de session de lecture et inversement, et les deux se ferment avec la connexion et à l'inactivité ; une lecture n'utilise jamais la session d'écriture (EXG-L8-06).
- **CA-L8-07** — Sur Vertica réel : une lecture s'exécute ; un `INSERT` sans confirmation n'a aucun effet ; avec confirmation il est visible depuis la session de lecture ; un `DROP` d'objet inexistant échoue proprement et la session d'écriture reste utilisable (EXG-L8-01, 05).
- **CA-L8-08** — Les statistiques d'un `SELECT` sont celles de son résultat : mêmes champs que `POST /stats`, `sampleRows`/`exact` corrects, SQL émis `FROM (…) AS q` ; une modification, `EXPLAIN` ou `SHOW` est refusé ; plafond `sampleRows` respecté sans exécution (EXG-L8-07).
- **CA-L8-09** — Sur Vertica réel, les statistiques d'un `SELECT` avec jointure, alias et `ORDER BY` donnent les bonnes valeurs ; les types viennent du résultat (EXG-L8-07).
- **CA-L8-10** — Interface : « Exécuter » (et Ctrl+Entrée) envoie la sélection si elle existe, sinon tout le texte ; le résultat s'affiche en tableau avec lignes, durée et indicateur de troncature ; « Annuler » interrompt (EXG-L8-09). *(Remplacé en partie par CA-L11-11.)*
- **CA-L8-11** — Une modification ouvre la confirmation ; « Annuler » n'exécute rien ; « Exécuter » renvoie `confirmWrite: true` et affiche le message (EXG-L8-11).
- **CA-L8-12** — La bascule affiche le résultat ou les statistiques dans le même onglet ; les statistiques utilisent la requête exécutée, pas le texte modifié depuis ; désactivées avant toute exécution et après une modification (EXG-L8-10).
- **CA-L8-13** — Auto-complétion (test unitaire du contexte) : après `FROM pub` des schémas, après `public.` des tables, après `c.` ou `public.clients.` des colonnes avec alias résolu ; mots-clés sinon ; noms quotés si nécessaire ; 100 propositions au plus (EXG-L8-12).
- **CA-L8-14** — Si le chargement des tables échoue, l'auto-complétion propose encore les mots-clés sans afficher d'erreur (EXG-L8-12).
- **CA-L8-20** — Une colonne proposée sans qualificatif saisi est écrite avec son origine : l'alias de la table s'il existe (`c.nom`), sinon `schéma.table.colonne` ; deux tables ayant une colonne de même nom donnent deux propositions ; après un qualificatif saisi (`c.`), le nom reste nu (EXG-L8-12, D-105).
- **CA-L8-16** — Le bouton « Exécuter » est coloré par la couleur d'accent du thème (clair et sombre), distincte de celle des autres boutons, sans couleur codée en dur (EXG-L8-09).
- **CA-L8-15** — Le menu contextuel d'une table ou vue propose « Requête SQL » et ouvre un onglet pré-rempli ; fermer puis rouvrir donne un onglet neuf (EXG-L8-13).
- **CA-L8-17** — Des colonnes homonymes donnent des noms distincts et la requête de statistiques porte la liste de noms ; sans homonyme, la requête est inchangée (EXG-L8-18).
- **CA-L8-21** — Trois requêtes dont un SELECT puis un INSERT : exécutées dans l'ordre, le résultat est celui du dernier SELECT ; une erreur à la deuxième empêche la troisième et le bilan dit « arrêt à la requête 2 sur 3 » ; une seule confirmation est demandée pour tout le script, avant la première requête, et refusée elle empêche tout lancement ; `statementRanges` donne les bornes de chaque requête (jest, EXG-L8-13).
- **CA-L8-22** — Reconnaissance du nom sous le curseur : `schéma.table` (y compris une vue), alias → table et schéma de la requête, table sans schéma (schéma par défaut, sinon un autre schéma), casse et guillemets ignorés ; aucune cible pour un nom inconnu, une colonne, un mot-clé, un schéma seul, une chaîne ou un commentaire (jest, EXG-L8-14).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L8-01, 02, 03, 04, 05, 06, 08 | unitaire / API | non |
| CA-L8-07, 09 | intégration | oui |
| CA-L8-13, 14 | jest | non |
| CA-L8-10, 11, 12, 15, 16 | jest + e2e Galata + feuille de style | non |

## Questions ouvertes liées

Q-17 (droits de création en intégration).

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
