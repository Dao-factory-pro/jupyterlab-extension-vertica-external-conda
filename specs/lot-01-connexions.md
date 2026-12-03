# Lot 1 — Connexions (backend)

- **Statut** : terminé ; changement de source des connexions (D-48, EXG-L1-02 et 11 à 15) livré, à valider en réel
- **Validation réelle** : CA-L1-03, 06, 09 et 11 réussis sur Vertica 25.4.0 (CE) le 2026-11-26, exécution n° 2 du rapport `RESULTATS-TI.md` (extension `57f9dc1`)
- **MVP** : oui
- **Dépend de** : lot 0
- **Règles transverses applicables** : RT-01, RT-03, RT-04, RT-05, RT-06, RT-07, RT-08

## Objectif

Le backend sait lister les connexions du fichier de connexions **au format VerticaPy** (sans dépendre du paquet
`verticapy`), tester l'une d'elles,
ouvrir une session en lecture seule et exécuter une requête bornée et annulable.

## Périmètre

### Inclus
- Lister les noms de connexions et en lire les paramètres dans le fichier de connexions au format VerticaPy
  (`connection_file.py`, lecture seule ; D-48).
- Tester une connexion : version de Vertica, base, utilisateur courant.
- Gérer une session par connexion (ouverture à la demande, réutilisation, fermeture après inactivité ou sur demande).
- Socle d'exécution (`execution.py`) : requête paramétrée, timeout, limite de lignes, annulation, exécution hors boucle Tornado.
- Mapping des erreurs vers le modèle commun.

### Exclus
- Lecture du catalogue (lot 2).
- Aucune interface.

## Exigences

- **EXG-L1-01** — `GET /connections` renvoie la liste triée des noms de connexions VerticaPy, sans aucune autre information.
- **EXG-L1-02** — Les connexions sont lues **uniquement** par le module `connection_file.py`, en lecture seule, dans le fichier de connexions au format VerticaPy ; `odbc.ini` n'est jamais lu, et le paquet `verticapy` n'est ni importé ni déclaré comme dépendance (D-48).
- **EXG-L1-11** — Emplacement du fichier, comme VerticaPy : la variable d'environnement `VERTICAPY_CONNECTION` si elle désigne un fichier existant (refus d'un chemin sous `/etc`, `/usr`, `/bin`, `/sbin`, `/var`, `/dev`, `/root`, `C:\Windows`, `C:\Program Files`, d'un lien symbolique ou d'un chemin contenant `..`) ; sinon `~/.vertica/connections.verticapy`. Le fichier et son dossier ne sont **jamais créés ni modifiés** ; un fichier absent donne une liste vide. Un fichier lisible par d'autres utilisateurs (droits `go+rwx`) est signalé dans les journaux, sans en afficher le contenu.
- **EXG-L1-12** — Format : fichier INI lu avec `configparser` (noms d'options sensibles à la casse, interpolation par défaut, comme VerticaPy) ; **une section = une connexion** ; la section `VERTICAPY_AUTO_CONNECTION` n'est pas listée ; la liste est triée (EXG-L1-01).
- **EXG-L1-13** — Les options d'une section sont converties comme le fait `verticapy.connection.read_dsn`, puis passées à `vertica_python.connect` : défauts `port=5433`, `user=dbadmin`, `unicode_error=ignore`, `session_label` propre à l'extension ; `host`/`server`/`servername` → `host` ; `uid` → `user` ; `pwd` → `password` ; `port` et `connection_timeout` numériques → entiers ; `ssl`, `autocommit`, `use_prepared_statements`, `connection_load_balance`, `disable_copy_local` → booléens (`true`, `t`, `yes`, `y`) ; `kerberosservicename` / `kerberoshostname` → `kerberos_service_name` / `kerberos_host_name` ; `oauth_config` (littéral Python) ; `backup_server_node` (liste littérale, sinon valeurs séparées par des virgules, **sans `exec`**) ; préfixe `vp_test_` retiré ; toute autre option passée telle quelle (dont `oauth_access_token`, `kerberos_*`, `tlsmode`…).
- **EXG-L1-14** — Option `env` : si la première option dont le nom commence par `env` vaut `true`/`t`/`yes`/`y`, les valeurs de `user`/`uid`/`password`/`pwd` sont les **noms de variables d'environnement** contenant l'identifiant et le secret ; une variable absente donne `CONNECTION_FAILED` avec le nom de la variable, jamais une valeur.
- **EXG-L1-15** — Comme `vertica_connection` de VerticaPy, l'extension ne rafraîchit pas elle-même un jeton OAuth (`oauth_refresh_token` n'est pas utilisé) : un `oauth_access_token` valide doit figurer dans le fichier ou être renouvelé par l'outil qui l'écrit.
- **EXG-L1-03** — `POST /connections/{name}/test` ouvre la session et renvoie `{version, database, user}` ; un nom inconnu donne `CONNECTION_NOT_FOUND`.
- **EXG-L1-04** — Les échecs d'authentification donnent `AUTH_FAILED` avec un message qui suggère de vérifier le ticket ou le jeton ; les échecs réseau donnent `CONNECTION_FAILED`.
- **EXG-L1-05** — Toute session ouverte est mise en lecture seule dès son ouverture ; si l'instruction échoue, la session est refusée (pas de repli silencieux).
- **EXG-L1-06** — Une session inactive depuis plus de 15 minutes est fermée ; `POST /connections/{name}/close` la ferme immédiatement ; l'appel suivant la rouvre.
- **EXG-L1-07** — Le moteur d'exécution applique un timeout, une limite de lignes et renvoie `TIMEOUT` ou `LIMIT_EXCEEDED` selon le cas.
- **EXG-L1-08** — Une exécution a un identifiant ; `POST /executions/{id}/cancel` l'interrompt côté Vertica et libère la session ; l'appelant reçoit `CANCELLED`.
- **EXG-L1-09** — Deux exécutions simultanées sur la même connexion respectent la règle RT-06 retenue et consignée dans `decisions.md`.
- **EXG-L1-10** — Aucun secret n'apparaît dans les réponses ni les journaux.

## Contrat

```
GET  /connections                 → 200 {"connections": ["nom1", "nom2"]}
POST /connections/{name}/test     → 200 {"version": "...", "database": "...", "user": "..."}
POST /connections/{name}/close    → 200 {"closed": true}
POST /executions/{id}/cancel      → 200 {"cancelled": true} | 404 si inconnue ou terminée
```

Interface Python interne (indicative) :
`ConnectionManager.get_session(name)`, `execute(session, sql, params, *, max_rows, timeout) -> ExecutionResult`.

## Critères d'acceptation

- **CA-L1-01** — Avec deux connexions définies, `/connections` renvoie exactement leurs noms triés, rien d'autre (EXG-L1-01, 10).
- **CA-L1-02** — Un test d'architecture vérifie que seul `connection_file.py` désigne le fichier de connexions, qu'aucun module ne lit `odbc.ini` et que `verticapy` n'est importé nulle part dans le paquet (EXG-L1-02).
- **CA-L1-03** — `test` sur une connexion valide renvoie version, base et utilisateur non vides (EXG-L1-03).
- **CA-L1-04** — `test` sur un nom inconnu renvoie 404 `CONNECTION_NOT_FOUND` (EXG-L1-03).
- **CA-L1-05** — Une authentification refusée renvoie `AUTH_FAILED`, un hôte injoignable renvoie `CONNECTION_FAILED` (EXG-L1-04).
- **CA-L1-06** — Sur Vertica réel, après ouverture, une instruction d'écriture (création d'une table temporaire de test, insertion) est refusée par la session (EXG-L1-05).
- **CA-L1-07** — Si l'instruction de lecture seule échoue (simulée), la session n'est pas utilisable et l'erreur est renvoyée (EXG-L1-05).
- **CA-L1-08** — Après `close`, l'appel suivant rouvre une session ; après 15 minutes simulées d'inactivité, la session est fermée (EXG-L1-06).
- **CA-L1-09** — Une requête qui dépasse le timeout (par exemple `SELECT` lourd ou attente simulée) renvoie `TIMEOUT` dans le délai plus une marge ; la session reste utilisable ensuite (EXG-L1-07).
- **CA-L1-19** — Le garde-fou de lecture de l'exécuteur ignore les chaînes, identifiants et commentaires : `SELECT 'a;b'`, `SELECT $$a;b$$`, `SELECT 1 -- a;b` passent, `SELECT 1; DROP TABLE t` et un `;` hors littéral sont refusés (RT-01 ; rapport TI n°5, C8).
- **CA-L1-10** — Une requête qui dépasse la limite de lignes renvoie les lignes autorisées et signale la troncature, ou `LIMIT_EXCEEDED` selon le contrat de l'appelant (EXG-L1-07).
- **CA-L1-11** — Sur Vertica réel, une requête longue lancée puis annulée s'arrête côté Vertica (visible dans `v_monitor.sessions` ou `query_requests`) et renvoie `CANCELLED` (EXG-L1-08).
- **CA-L1-12** — Deux exécutions simultanées : comportement conforme à la décision consignée (EXG-L1-09).
- **CA-L1-14** — Sur un fichier de test, chaque option est convertie comme décrit (alias, entiers, booléens, Kerberos, `oauth_config`, `backup_server_node`, `vp_test_`, options inconnues, défauts), sans exécuter de code (EXG-L1-13).
- **CA-L1-15** — Emplacement : `VERTICAPY_CONNECTION` existant est utilisé, inexistant est ignoré au profit de `~/.vertica/connections.verticapy` ; chemins système, lien symbolique et `..` sont refusés ; fichier absent = liste vide, aucun fichier ni dossier créé, contenu du fichier inchangé (EXG-L1-11).
- **CA-L1-16** — Liste : sections triées sans `VERTICAPY_AUTO_CONNECTION` ; section inconnue → `CONNECTION_NOT_FOUND` ; fichier invalide → erreur sans valeur de secret (EXG-L1-12).
- **CA-L1-17** — Option `env` : identifiant et secret viennent des variables d'environnement ; variable absente → `CONNECTION_FAILED` qui nomme la variable sans afficher de valeur (EXG-L1-14).
- **CA-L1-18** — Parité : sur un fichier couvrant toutes les options, le résultat est identique à `verticapy.connection.read_dsn` (hors `session_label`) ; le test est ignoré si VerticaPy n'est pas installé (EXG-L1-13).
- **CA-L1-13** — Les journaux d'un test d'échec d'authentification ne contiennent ni mot de passe ni jeton (EXG-L1-10).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L1-01, 02, 04, 05, 07, 08, 10, 12, 13 | unitaire / API | non |
| CA-L1-14 à 18 | unitaire (fichiers temporaires) | non |
| CA-L1-03, 06, 09, 11 | intégration | oui |

## Questions ouvertes liées

Q-04, Q-10, Q-11, Q-14. Ce lot commence par un court spike sur le Vertica réel
pour trancher Q-10, Q-11 et Q-14, consigné dans `decisions.md`.
