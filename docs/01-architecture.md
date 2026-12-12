# Architecture

## Vue d'ensemble

![Architecture : navigateur, serveur JupyterLab, Vertica](schemas/architecture.svg)

Le navigateur ne voit jamais de secret : il envoie des intentions (« colonnes de s.t », « aperçu de s.t »), le backend construit et
exécute le SQL. **Seule exception : l'éditeur SQL (lot 8)**, où le SQL saisi par l'utilisateur est exécuté (lectures en lecture seule,
modifications confirmées sur une session d'écriture distincte ; voir RT-01, RT-02 et D-45). Le mot de passe de la boîte
d'authentification (lot 14) est envoyé une fois au serveur et jamais conservé (RT-03).

## Pile technique

- JupyterLab ≥ 4.2, < 5 ; extension frontend TypeScript + React.
- Extension serveur Python (`jupyter-server`, handlers Tornado authentifiés, protection XSRF native).
- Connexion Vertica : `vertica-python` ; les connexions nommées sont lues dans le fichier de connexions au format
  VerticaPy (`connection_file.py`, lecture seule), sans dépendre du paquet `verticapy` (D-48).
- Authentification Kerberos et LDAP : `auth.py` (sonde, `kinit`, module facultatif `kerberos`) ; voir la
  [synthèse](synthese.md) § 3 et le lot 14.
- Aucun accès à Internet : `reseau.py` refuse les connexions sortantes vers une adresse publique ([sécurité réseau](securite-reseau.md)).
- Squelette généré à l'origine depuis le modèle officiel des extensions JupyterLab (type frontend + serveur).
- Distribution : paquet pip (wheel) installé dans l'environnement conda global.

## Arborescence

```
jupyterlab-vertica-explorer/
├── pyproject.toml, package.json, environment.yml
├── jupyterlab_vertica_explorer/        # extension serveur (Python)
│   ├── __init__.py, handlers.py        # enregistrement, routes REST
│   ├── connection_file.py, connections.py   # lot 1 : fichier de connexions, sessions
│   ├── auth.py                         # lot 14 : sonde, Kerberos, LDAP
│   ├── catalog.py                      # lot 2 : catalogue et son cache (docs/cache-catalogue.md)
│   ├── sqlgen.py, sqlscan.py, sqlrun.py     # quoting et SELECT ; analyse et exécution de l'éditeur SQL
│   ├── execution.py, limits.py         # exécution bornée, annulation ; plafonds
│   ├── preview.py, stats.py            # lots 6 et 7
│   ├── serialize.py, reserved.py       # sérialisation des valeurs ; mots réservés
│   ├── errors.py, i18n.py, secrets_filter.py  # erreurs, traduction des messages, filtrage des secrets
│   ├── reseau.py                       # blocage des connexions vers Internet
│   └── tests/
├── src/                                # extension frontend (TypeScript, React)
│   ├── index.ts, api.ts, labels.ts, help.tsx, panel.tsx
│   ├── tree/, actions/, preview/, stats/    # lots 3 à 7
│   ├── sql/, files/, table/            # lots 8, 9, 11, 13 : éditeur, fichiers et historique, tableaux
│   ├── auth/                           # lot 14 : boîte d'authentification
│   └── __tests__/                      # jest
├── schema/plugin.json                  # paramètres utilisateur
├── ui-tests/                           # Galata (Playwright), API simulée
├── tools/                              # scripts : traçabilité, schémas, diagnostic, exploration, wheel « tout compris », alignement de package.json sur un registre npm interne
├── tests/                              # tests du dépôt : documentation, outils
├── docs/                               # documentation (point d'entrée : docs/synthese.md)
└── specs/                              # une fiche par lot
```

## API REST (contrat entre le frontend et le serveur)

Préfixe : `/vertica-explorer/api`. Toutes les réponses sont du JSON.
Toutes les routes ont besoin d'une session Jupyter authentifiée.
La connexion est désignée par son nom (`connection`).

| Méthode | Route | Lot | Rôle |
|---|---|---|---|
| GET | `/health` | 0 | Version et état de l'extension |
| GET | `/connections` | 1 | Noms des connexions du fichier de connexions (format VerticaPy) |
| POST | `/connections/{name}/test` | 1 | Teste la connexion (version, base, utilisateur) |
| POST | `/connections/{name}/close` | 1 | Ferme la session (reconnexion au prochain appel) |
| GET | `/connections/{name}/auth-info?login=` | 14 | État d'authentification : login proposé, méthode exigée (sonde), Kerberos disponible, chiffrement ; **sans secret** |
| GET | `/connections/{name}/kerberos-ticket?login=` | 22 | État du ticket Kerberos (`state`, `expiresInS`, `renewalFailed`) ; renouvelle un ticket proche de son terme ; ni sonde ni connexion ; **sans secret** |
| POST | `/connections/{name}/authenticate` | 14 | Corps : login, mot de passe, `write` (session d'écriture) ; ouvre la session ; ne renvoie que la méthode |
| GET | `/connections/{name}/catalog[?size=true]` | cache, 16 | État du cache du catalogue (`absent`, `loading`, `objects`, `ready`, `error`, dates, effectifs) ; `size=true` ajoute `sizeBytes`, la taille estimée en octets |
| POST | `/connections/{name}/catalog/refresh` | cache | Jette et relit tout le catalogue de la connexion |
| POST | `/connections/{name}/schemas/{schema}/catalog/refresh` | cache | Relit un seul schéma |
| GET | `/schemas?connection=` | 2 | Liste des schémas |
| GET | `/schemas/{schema}/objects?connection=&kind=&q=&offset=&limit=` | 2 | Tables et vues d'un schéma (`kind` = `table`, `view`, `all`) |
| GET | `/schemas/{schema}/objects/{name}/columns?connection=` | 2 | Colonnes (nom, type, nullable, position) |
| GET | `/search?connection=&q=&limit=` | 2 | Recherche d'objets par nom dans tous les schémas |
| GET | `/columns/search?connection=&q=&limit=&schema=` | 2 | Recherche de colonnes (tables et vues), dans un schéma ou tous |
| GET | `/objects/info?connection=&schema=&object=` | 2 | Type (table, table temporaire, vue) et date de création |
| POST | `/sql/select` | 5 | Génère un `SELECT` (corps : connexion, schéma, objet, colonnes, limite) |
| POST | `/preview` | 6 | Aperçu des données (`"async": true` : voir le lot 18) |
| POST | `/stats` | 7 | Statistiques de colonnes |
| GET | `/stats/estimate?connection=&schema=&object=` | 7 | Nombre de lignes exact par `SELECT COUNT(*)` (D-93) ; le nom « estimate » est conservé |
| POST | `/sql/run` | 8 | Exécute une requête saisie (lecture, ou modification confirmée) |
| POST | `/sql/stats` | 8 | Statistiques du résultat d'une requête de lecture |
| GET | `/executions/{id}` | 15 | État d'une exécution lancée avec `"async": true` (`running`, `done` + résultat, `error` + erreur) |
| POST | `/executions/{id}/cancel` | 6 | Annule une exécution en cours |

Détails des paramètres et des réponses : dans la fiche de chaque lot, qui prévaut sur ce tableau en cas d'écart (corriger alors ce
tableau). Les routes marquées « cache » sont décrites dans [le cache du catalogue](cache-catalogue.md) (D-69, D-70).

### Modèle d'erreur

```json
{ "code": "AUTH_FAILED", "message": "…lisible…", "detail": "…technique, sans secret…" }
```

Codes communs : `CONNECTION_NOT_FOUND` (404), `AUTH_FAILED` (401, déclenche la boîte d'authentification),
`AUTH_REFUSED` (401, mot de passe refusé, lot 14), `AUTH_UNAVAILABLE` (424, aucune méthode possible, lot 14),
`CONNECTION_FAILED` (502), `OBJECT_NOT_FOUND` (404), `INVALID_REQUEST` (400),
`LIMIT_EXCEEDED` (400), `QUERY_FAILED` (400, message de la base, lot 8), `TIMEOUT` (408),
`CONFIRMATION_REQUIRED` (409, lot 8), `CANCELLED` (499), `INTERNAL` (500).

## Paramètres utilisateur (`schema/plugin.json`)

| Clé | Défaut | Usage |
|---|---|---|
| `defaultConnection` | vide | Connexion proposée au démarrage |
| `hideSystemSchemas` | `true` | Masque `v_catalog`, `v_monitor`, `v_internal`, etc. |
| `pageSize` | 200 | Taille d'une page de l'arbre |
| `doubleClickAction` | `preview` | `preview` (aperçu d'une table ou vue), `insert` ou `copy` |
| `selectDefaultLimit` | 100 | `LIMIT` du `SELECT` généré |
| `selectInsertTemplate` | `raw` | Gabarit d'insertion du `SELECT` (lot 5) |
| `previewDefaultRows` | 100 | Lignes de l'aperçu |
| `language` | `auto` | Langue de l'interface : `auto`, `fr` ou `en` |
| `sqlDefaultRows` | 1000 | Lignes affichées par l'éditeur SQL (lot 8) |
| `sqlMaxRows` | 10000 | Plafond de lignes de l'éditeur SQL |
| `previewMaxRows` | 1000 | Plafond absolu de l'aperçu |
| `queryTimeoutSeconds` | 1800 | Timeout des requêtes de données (aperçu, éditeur SQL) : 30 minutes |
| `statsTimeoutSeconds` | 120 | Timeout global des statistiques |
| `statsSampleRows` | 10000 | Taille d'échantillon des statistiques |
| `statsMaxSampleRows` | 10000000 | Plafond de l'échantillon |

Les plafonds (`previewMaxRows`, `statsMaxSampleRows`) sont appliqués aussi côté serveur : le navigateur ne peut pas les contourner.
Les variables d'environnement du serveur (`VEXP_*`, `KERBEROS_*`, `KRB5_CONFIG`) sont décrites **une seule fois**, dans
l'[installation](installation.md).

Voir aussi : [synthèse](synthese.md) · [règles transverses](02-regles-transverses.md).
