# Lot 6 — Prévisualisation des données

- **Statut** : terminé ; lignes suivantes (EXG-L6-13, 14) livrées ; ajouts EXG-L6-11 à 12 et CA-L6-12 à 15 (fiche, onglet unique, intervalles et tableaux) livrés, à valider en réel
- **Validation réelle** : CA-L6-01, 03, 04, 06 et 11 réussis sur Vertica 25.4.0 (CE) le 2026-11-26 (rapport `RESULTATS-TI.md` du dépôt d'intégration)
- **MVP** : oui
- **Dépend de** : lots 1 et 3
- **Règles transverses applicables** : RT-01, RT-02, RT-05, RT-07, RT-08, RT-12, RT-13, RT-15, RT-17

## Objectif

L'utilisateur voit les premières lignes d'une table ou d'une vue dans un onglet
de JupyterLab, sans risque pour le cluster, et peut annuler.

## Périmètre

### Inclus
- Route `POST /preview` et action « Prévisualiser » (menu contextuel, bouton).
- Onglet de résultat dans la zone principale : tableau, nombre de lignes, durée ; fiche de l'objet
  (type, date de création, lignes estimées) ; **onglet partagé avec les statistiques** (bascule, EXG-L6-12).
- Double-clic sur une table ou vue = aperçu par défaut (lot 4, EXG-L4-04).
- Choix du nombre de lignes, plafond serveur, timeout, annulation ; **lignes suivantes** par paquets (EXG-L6-13).
- Sérialisation des valeurs (RT-12).

### Exclus
- Tri, filtre, retour aux lignes précédentes, export.
- SQL libre : voir le lot 8 (éditeur SQL).

## Exigences

- **EXG-L6-01** — `POST /preview` renvoie les `rows` premières lignes de l'objet, avec nom et type de chaque colonne, le nombre de lignes renvoyées et la durée.
- **EXG-L6-02** — Le nombre de lignes demandé vaut `previewDefaultRows` par défaut, et ne peut pas dépasser `previewMaxRows` : au-delà, le serveur refuse (`LIMIT_EXCEEDED`) sans exécuter.
- **EXG-L6-03** — La requête s'exécute avec le timeout `queryTimeoutSeconds` ; en cas de dépassement, `TIMEOUT` est renvoyé et la requête est arrêtée côté Vertica.
- **EXG-L6-04** — Un aperçu annulable : un bouton « Annuler » pendant l'exécution appelle `POST /executions/{id}/cancel` ; l'onglet affiche « Annulé ».
- **EXG-L6-05** — La requête est construite côté serveur (`SELECT * FROM schéma.objet LIMIT n`, identifiants revalidés et quotés) ; aucun SQL ne vient du navigateur.
- **EXG-L6-06** — Les valeurs sont sérialisées selon RT-12 : `NULL` affiché en gris italique, textes longs tronqués avec infobulle sur la valeur complète (jusqu'à 1 000 caractères), nombres alignés à droite.
- **EXG-L6-07** — L'onglet affiche l'objet, la connexion, le nombre de lignes, la durée et la valeur de la limite ; l'en-tête indique le type de chaque colonne.
- **EXG-L6-08** — Un champ permet de changer le nombre de lignes (1 à `previewMaxRows`) et de relancer ; une relance remplace le résultat de l'onglet.
- **EXG-L6-09** — Une table vide affiche « Aucune ligne » ; une erreur affiche message et « Réessayer ».
- **EXG-L6-10** — Un tableau de 1 000 lignes × 200 colonnes reste fluide (virtualisation des lignes et colonnes ou équivalent).
- **EXG-L6-11** — L'onglet affiche une **fiche de l'objet** : type (*Table*, *Table temporaire*, *Vue*), date de création, et, pour une table, un **bouton « Estimer le nombre de lignes »** (P-15, D-71). L'estimation (`/stats/estimate`, à partir de `v_monitor.projection_storage`) **n'est jamais lancée à l'ouverture** de l'aperçu : elle part seulement sur clic, affiche « Estimation en cours… » pendant l'attente, puis la valeur préfixée « ≈ » ; « — » pour une vue ou si elle est indisponible, avec « Réessayer » en cas d'erreur. `/objects/info` ne lit pas les projections et part à l'ouverture ; en cas d'échec, les champs affichent « — » sans bloquer l'aperçu.
- **EXG-L6-12** — L'aperçu et les statistiques d'un objet partagent **un seul onglet** (un onglet par table ou vue) ; une **bascule « Aperçu | Statistiques »** en haut de l'onglet n'affiche que l'un des deux. Chaque vue garde son état (résultat, saisie) : repasser à l'aperçu ne le relance pas. Le titre de l'onglet suit la vue affichée. Les commandes « Prévisualiser » et « Statistiques » ouvrent ou activent cet onglet dans la vue correspondante.
- **EXG-L6-13** — Un bouton « Lignes suivantes » ajoute **sous** les lignes déjà affichées le paquet suivant, de la taille du champ « Lignes » (donc au plus `previewMaxRows`) : `POST /preview` accepte un `offset` (entier ≥ 0, défaut 0) et le SQL est `SELECT * FROM "s"."t" LIMIT n OFFSET k` (sans `OFFSET` quand `k` vaut 0). Le bouton disparaît quand un paquet renvoie moins de lignes que demandé (« Fin des données ») ; le total affiché est plafonné à 20 000 lignes (message). « Relancer » revient au premier paquet. L'ordre des lignes n'étant pas garanti sans tri par Vertica, un avertissement discret indique que des lignes peuvent se répéter ou manquer entre deux paquets.
- **EXG-L6-14** — Le titre de l'onglet est **`schéma.objet`** seul, que l'aperçu ou les statistiques soient affichés ; la bascule indique la vue active (P-09).

## Contrat

```
POST /preview
{"connection": "C", "schema": "public", "object": "clients", "rows": 100, "offset": 0,
 "timeoutSeconds": 30, "executionId": "pv…"}      # offset, timeoutSeconds, executionId : optionnels
→ 200 {"executionId": "…",
       "columns": [{"name": "id", "type": "int"}, ...],
       "rows": [[1, "Dupont"], ...],
       "rowCount": 100, "limit": 100, "offset": 0, "truncatedCells": [[0, 1]],
       "elapsedMs": 142}
```

`truncatedCells` : paires (ligne, colonne) dont la valeur a été tronquée.

Précisions (D-27) : `executionId` est **choisi par le client** (8 à 64 caractères `[A-Za-z0-9_-]`) pour
pouvoir appeler `POST /executions/{id}/cancel` *pendant* la requête ; le serveur en génère un s'il
est absent. `rows` absent = `previewDefaultRows` du serveur ; `timeoutSeconds` absent =
`queryTimeoutSeconds` du serveur. Les plafonds sont ceux du serveur (voir `limits.py`).

## Critères d'acceptation

- **CA-L6-01** — Sur Vertica réel, l'aperçu d'une table de 10 000 lignes avec `rows: 50` renvoie 50 lignes, les colonnes attendues et leurs types (EXG-L6-01).
- **CA-L6-02** — `rows` au-dessus de `previewMaxRows` est refusé avec `LIMIT_EXCEEDED` sans requête émise (EXG-L6-02).
- **CA-L6-03** — Avec `queryTimeoutSeconds = 1` et une vue lente de test, la réponse est `TIMEOUT` dans le délai plus une marge, la requête n'est plus visible dans les sessions actives de Vertica, et un nouvel aperçu fonctionne ensuite (EXG-L6-03).
- **CA-L6-04** — Annuler un aperçu lent arrête la requête côté Vertica ; l'onglet affiche « Annulé » (EXG-L6-04).
- **CA-L6-05** — Un test vérifie que le SQL émis est exactement `SELECT * FROM "s"."t" LIMIT n` et que les identifiants sont revalidés (EXG-L6-05).
- **CA-L6-06** — Valeurs de la fixture : `NULL` distinct de la chaîne `"NULL"` ; décimal de 30 chiffres conservé en chaîne ; date en ISO 8601 ; binaire en hexadécimal tronqué ; texte de 5 000 caractères tronqué à 1 000 avec indication (EXG-L6-06).
- **CA-L6-07** — L'onglet affiche objet, connexion, nombre de lignes, durée et type des colonnes (EXG-L6-07).
- **CA-L6-08** — Changer le nombre de lignes à 20 et relancer remplace le contenu de l'onglet existant ; une valeur hors bornes est refusée dans le champ (EXG-L6-08).
- **CA-L6-09** — La table vide et l'erreur ont leur affichage dédié (EXG-L6-09).
- **CA-L6-10** — 1 000 lignes × 200 colonnes : défilement fluide, pas plus de quelques centaines de nœuds DOM de cellules à la fois (EXG-L6-10).
- **CA-L6-11** — Sur Vertica réel, une tentative d'écriture via la session de l'aperçu est refusée (RT-01), et aucun chemin de code de ce lot n'émet autre chose qu'un `SELECT` (test d'analyse).
- **CA-L6-12** — La fiche affiche le type et la date de création ; pour une table, le bouton « Estimer le nombre de lignes » ; l'estimation n'est **pas** appelée à l'ouverture de l'aperçu (aucun appel à `/stats/estimate` tant que l'utilisateur ne clique pas) ; pour une vue : « Vue » et « — » pour les lignes, sans bouton ; si `/objects/info` échoue, l'aperçu s'affiche quand même (EXG-L6-11).
- **CA-L6-13** — La bascule passe de l'aperçu aux statistiques dans le même onglet (aucun onglet ajouté, titre mis à jour) et revient à l'aperçu sans le relancer ; « Statistiques » dans le menu contextuel réutilise l'onglet (EXG-L6-12).
- **CA-L6-16** — « Lignes suivantes » envoie `offset` = nombre de lignes déjà affichées, ajoute le paquet sous le tableau (lignes et cellules tronquées recalées), met à jour le total et la durée ; le bouton disparaît après un paquet incomplet ; au-delà de 20 000 lignes affichées il est désactivé avec un message ; « Relancer » revient au premier paquet (EXG-L6-13).
- **CA-L6-17** — Serveur : `offset` négatif, non entier ou booléen est refusé sans requête ; avec `offset` 0 le SQL reste exactement `SELECT * FROM "s"."t" LIMIT n` ; avec `offset` k, `... LIMIT n OFFSET k` ; la réponse renvoie `offset` (EXG-L6-13).
- **CA-L6-19** — La bascule « Aperçu | Statistiques » garde sa taille quand la table a beaucoup de colonnes (elle ne rétrécit pas ; EXG-L6-12).
- **CA-L6-18** — Le titre de l'onglet est `schéma.objet`, sans « Aperçu » ni « Statistiques », avant et après la bascule (EXG-L6-14).
- **CA-L6-14** — Les intervalles (`relativedelta` ou `timedelta`) sont rendus en texte lisible (`15 minutes` → `00:15:00`, `10 months`, `1 year 2 months 3 days 04:05:06`) et jamais sous la forme `relativedelta(...)` (RT-12 ; `RESULTATS-TI.md` C4).
- **CA-L6-15** — Un tableau (`ARRAY`) est rendu en chaîne JSON à guillemets doubles (`[10, 20, 30]`, `["a10", "b"]`), ses éléments suivant RT-12 (décimaux, dates) ; le texte est tronqué à 1 000 caractères comme les autres valeurs (RT-12 ; `RESULTATS-TI.md` C5).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L6-01, 03, 04, 06, 11 | intégration | oui |
| CA-L6-02, 05, 14, 15 | unitaire / API | non |
| CA-L6-07 à 10, 12, 13, 16, 18 | jest + e2e Galata | non |
| CA-L6-19 | feuille de style | non |
| CA-L6-17 | unitaire / API | non |

## Questions ouvertes liées

Q-11, Q-14.
