# Lot 18 — Exécutions longues en arrière-plan

- **Statut** : terminé (code livré ; à valider derrière le proxy de l'utilisateur, B39)
- **MVP** : non
- **Dépend de** : lots 6, 7, 8
- **Règles transverses applicables** : RT-03, RT-06, RT-09, RT-12

## Objectif

Une requête longue (aperçu, statistiques, éditeur SQL) ne fait plus échouer le navigateur quand un proxy ou un répartiteur coupe les
connexions HTTP inactives au bout de 30 à 60 s. Le délai de la requête (30 min par défaut) est enfin celui que l'utilisateur obtient.

## Contexte

Jusqu'au lot 14, `POST /sql/run`, `/sql/stats`, `/preview` et `/stats` restaient **ouverts pendant toute l'exécution** : aucun octet
n'était échangé pendant la requête. Un composant placé entre le navigateur et le serveur JupyterLab (proxy inverse, JupyterHub,
répartiteur, VPN) qui coupe les connexions HTTP inactives tuait la requête côté navigateur vers 30 à 60 s, alors que le délai serveur
(`queryTimeoutSeconds`, 1800 s) n'était pas écoulé. Un notebook n'a pas ce défaut : il passe par un WebSocket (D-87).

## Périmètre

### Inclus
- Le mode **asynchrone** (`"async": true`) des quatre POST longs : le POST rend aussitôt, le résultat se lit ensuite.
- `GET /executions/{id}` : état d'une exécution lancée de cette façon.
- Le navigateur lance toujours ces quatre appels en mode asynchrone et interroge l'état par de courtes requêtes.

### Exclus
- Le chargement du catalogue (GET d'un schéma ou d'une page d'objets qui attend le premier chargement) : voir Q-51.
- La reprise d'une exécution après rechargement de la page ou redémarrage du serveur.
- Tout stockage sur disque : le registre est en mémoire.

## Exigences

- **EXG-L18-01** — `POST /preview`, `/stats`, `/sql/run` et `/sql/stats` acceptent `"async": true` ; le serveur répond alors **aussitôt** par `202 {"executionId", "status": "running"}` sans attendre la fin du travail.
- **EXG-L18-02** — `GET /executions/{id}` répond `{"status": "running"}`, puis `{"status": "done", "result": …}` (le corps que le mode synchrone aurait rendu) ou `{"status": "error", "error": {code, message, detail}}` avec **le même code d'erreur** que le mode synchrone ; le message est traduit selon la langue de la requête d'interrogation.
- **EXG-L18-03** — Sans `async`, le comportement est inchangé (réponse à la fin de l'exécution, erreurs en code HTTP).
- **EXG-L18-04** — En mode asynchrone, `executionId` est **obligatoire**, valide (même règle que l'annulation) et **unique** parmi les exécutions suivies ; une exécution inconnue ou oubliée donne `404 OBJECT_NOT_FOUND`.
- **EXG-L18-05** — L'annulation (`POST /executions/{id}/cancel`) est inchangée ; l'exécution annulée se termine par l'erreur `CANCELLED`.
- **EXG-L18-06** — Le registre est **en mémoire**, borné : un résultat terminé est gardé 10 minutes (interrogations répétées possibles), au plus 200 exécutions sont suivies (`LIMIT_EXCEEDED` au-delà).
- **EXG-L18-07** — Une exception inattendue devient l'erreur `INTERNAL` (détail passé par `sanitize`, aucun secret).
- **EXG-L18-08** — Le navigateur interroge à intervalles croissants (150, 300, 600, 1000 puis 1500 ms), tolère jusqu'à 4 échecs réseau consécutifs, ne retente pas une réponse d'erreur du serveur, et reçoit pour une erreur d'exécution le même code qu'en mode synchrone (`CONFIRMATION_REQUIRED`, `AUTH_FAILED`, `CANCELLED`, `TIMEOUT`…).

## Contrat

| Méthode | Route | Rôle |
|---|---|---|
| POST | `/preview`, `/stats`, `/sql/run`, `/sql/stats` | corps habituel ; avec `"async": true` et un `executionId` : réponse `202 {executionId, status: "running"}` |
| GET | `/executions/{id}` | `{"status": "running"}` ; `{"status": "done", "result": …}` ; `{"status": "error", "error": {code, message, detail}}` ; `404` si inconnue ou oubliée |

Code : `jupyterlab_vertica_explorer/jobs.py` (registre), `handlers.py` (`LongRunHandler`, `ExecutionStatusHandler`),
`src/long-run.ts` (interrogation), `src/api.ts` (`requestLong`).

## Critères d'acceptation

- **CA-L18-01** — Étant donné une requête bloquée côté base, quand on envoie le POST avec `async`, alors la réponse `202` revient avant la fin de la requête, l'état est `running`, puis `done` avec le résultat une fois la base libérée, et reste lisible plusieurs fois (EXG-L18-01, 02).
- **CA-L18-02** — Sans `async`, la réponse est celle d'avant (EXG-L18-03).
- **CA-L18-03** — Une requête de modification non confirmée donne `error` / `CONFIRMATION_REQUIRED` par l'état ; le message est en anglais avec l'en-tête de langue `en` (EXG-L18-02).
- **CA-L18-04** — L'annulation d'une exécution en arrière-plan donne `error` / `CANCELLED` (EXG-L18-05).
- **CA-L18-05** — Sans `executionId`, avec un identifiant invalide ou déjà suivi : `400` ; identifiant inconnu : `404` (EXG-L18-04).
- **CA-L18-06** — Les quatre routes longues utilisent le mode asynchrone (EXG-L18-01).
- **CA-L18-07** — Un résultat terminé est oublié après le délai ; le nombre d'exécutions suivies est borné (EXG-L18-06).
- **CA-L18-08** — Une exception inattendue donne `INTERNAL` (EXG-L18-07).
- **CA-L18-09** — Le navigateur lance une fois, interroge jusqu'à `done`, avec une attente qui grandit puis se stabilise à 1500 ms (jest, EXG-L18-08).
- **CA-L18-10** — Une erreur d'exécution garde son code côté navigateur (jest, EXG-L18-08).
- **CA-L18-11** — Quelques échecs réseau sont tolérés, une réponse d'erreur du serveur n'est pas retentée (jest, EXG-L18-08).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L18-01 à 08 | API (`test_execution_async.py`) | non |
| CA-L18-09 à 11 | jest (`long-run.spec.ts`) | non |

## Questions ouvertes liées

Q-51 (chargement du catalogue). Décision : D-87.

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
