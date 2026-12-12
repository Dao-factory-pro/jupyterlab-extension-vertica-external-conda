# Bibliothèques de premier niveau (npm et Python)

Ce document liste **uniquement ce que le projet déclare lui-même** (`package.json`, `ui-tests/package.json`, `pyproject.toml`,
`environment.yml`), pas leurs dépendances. Pour chacune : à quoi elle sert, et si on peut raisonnablement s'en passer.
Les constats viennent d'une lecture du code (`grep` des imports). Les paquets inutiles ont déjà été retirés (liste en fin de page).

Légende de la colonne « Se passer de… » : **non** = indispensable ; **possible** = gain réel, effort faible ; **bof** = faisable
mais le gain ne justifie pas l'effort ou le risque.

## 1. Python — exécution (installées chez l'utilisateur)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `jupyter_server` (>=2.13) | Serveur hôte : les routes `/vertica-explorer/api/…` sont des handlers Jupyter (authentification, jeton, XSRF, `tornado`). | **non** — c'est la plate-forme de l'extension. |
| `vertica-python` (>=1.3) | Pilote Vertica : connexion, curseurs, annulation, TLS, Kerberos (`kerberos_service_name`). | **non** — le remplacer (ODBC, protocole à la main) coûterait bien plus cher que la dépendance. |
| `tornado` (importé directement, non déclaré) | Handlers HTTP. Arrive avec `jupyter_server`. | Rien à retirer ; on peut la déclarer explicitement pour être honnête (une ligne). |
| `kerberos` / `pykerberos` (lot 14) | Module exigé par `vertica-python` pour l'authentification GSSAPI. Dépendance du paquet conda (D-101) ; absent des wheels. | **non** : Kerberos est la méthode d'authentification. |

Tout le reste du code serveur n'utilise que la bibliothèque standard (`re`, `dataclasses`, `subprocess` pour `kinit`/`klist`,
`configparser` pour le fichier de connexions, etc.). Le projet est déjà minimal côté exécution : **rien à supprimer ici**.

## 2. Python — développement et tests (`pyproject.toml`, extras `dev` et `test`, et `environment.yml`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `jupyterlab` (>=4) | Hôte de l'extension ; nécessaire pour construire et lancer. | **non**. |
| `jupyter-builder` | Construit l'extension frontend (`jupyter-builder build`). | **non**. |
| `hatchling`, `hatch-jupyter-builder`, `hatch-nodejs-version` | Construction du wheel ; la version est lue dans `package.json`. | **non** (chaîne de build standard des extensions). |
| `python-build`, `conda-build`, `conda` | Construction du wheel et du paquet conda de référence (`make wheel`, `make package`, release). | **non**. |
| `pytest`, `pytest-jupyter[server]`, `pytest-asyncio` | Tests ; `pytest-jupyter` fournit `jp_fetch` et `jp_web_app` (routes testées sans vrai serveur). | **non**. |
| `pytest-cov`, `coverage` | Couverture, lancée par la CI (`pytest --cov`). | **bof**. |
| `verticapy` | Test **facultatif** de parité du fichier de connexions (CA-L1-18), ignoré s'il est absent. | **possible** — figer la parité dans des cas écrits à la main. |
| `ruff`, `mypy` | Lint, format et typage Python. | **ruff : non** ; **mypy : bof** (attrape de vrais défauts). |
| `nodejs` | Construction du frontend (`jlpm`). | **non**. |
| `krb5` (système/conda) | Fournit `kinit`, `klist` et la bibliothèque GSSAPI pour le lot 14. Dépendance du paquet conda (D-101). | **non** : Kerberos est la méthode d'authentification. |

## 3. npm — exécution (`dependencies`, empaquetées ou partagées avec JupyterLab)

Presque tout est **fourni par JupyterLab** (modules « partagés » : ils ne sont pas dupliqués dans le bundle de l'extension). Les
déclarer sert surtout à compiler et à exprimer la compatibilité.

| Paquet | Rôle dans le projet | Se passer de… |
|---|---|---|
| `@jupyterlab/application` | Déclaration du plugin, `app.commands`, restauration de disposition. | **non**. |
| `@jupyterlab/apputils` | Boîtes de dialogue, notifications, palette de commandes, widgets React (8 fichiers). | **non**. |
| `@jupyterlab/ui-components` | `ReactWidget`, icônes, éléments d'interface JupyterLab (6 fichiers). | **non**. |
| `@jupyterlab/services` | `ServerConnection` : appels REST authentifiés (jeton + XSRF) ; `Contents` pour lire/écrire les fichiers. | **non** — refaire l'authentification à la main serait fragile. |
| `@jupyterlab/coreutils` | `URLExt` (assemblage des URL) dans `api.ts`. | **possible** — 5 lignes de code (`join`/`encodeURIComponent`) suffisent ; une dépendance de moins (elle reste présente de toute façon via `services`). Gain faible. |
| `@jupyterlab/codeeditor`, `@jupyterlab/codemirror`, `@codemirror/state`, `@codemirror/view`, `@codemirror/autocomplete` | Éditeur SQL : éditeur JupyterLab, auto-complétion (lots 8 et 13), repérage de la requête dans la marge, soulignement des erreurs. | **non** pour l'éditeur ; **bof** pour `@codemirror/autocomplete` (utiliser l'API de complétion de JupyterLab demanderait de tout réécrire). |
| `@jupyterlab/docmanager`, `@jupyterlab/filebrowser`, `@jupyterlab/fileeditor`, `@jupyterlab/notebook` | Insérer du SQL dans le fichier ou la cellule actifs, ouvrir/enregistrer des scripts, dossier courant de l'explorateur de fichiers. | **non** tant que ces fonctions existent. |
| `@jupyterlab/settingregistry` | Réglages (langue, lignes max., délais). | **non**. |
| `@jupyterlab/statedb` | Mémoire de la dernière connexion, du dernier login (jamais le mot de passe), de l'historique. | **possible** — `localStorage` ferait l'affaire mais perdrait la restauration par espace de travail ; **bof**. |
| `@jupyterlab/translation` | Lit la langue de JupyterLab pour `language: auto`. | **possible** — `document.documentElement.lang`/`navigator.language` ; gain minime. |
| `@lumino/coreutils`, `@lumino/messaging`, `@lumino/widgets` | Types (`ReadonlyPartialJSONValue`, `Message`) et `Widget` utilisés par les dialogues et l'insertion. | **bof** — usages ponctuels (1 à 4 fichiers) ; arrivent de toute façon avec JupyterLab. |
| `react` | Tous les composants (arbre, tableaux, boîtes). | **non**. |

## 4. npm — développement et tests (`devDependencies`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `typescript` | Compilation et typage. | **non**. |
| `@jupyter/builder` | Construction de l'extension (rspack). | **non**. |
| `eslint`, `@eslint/js`, `typescript-eslint`, `globals`, `eslint-config-prettier` | Lint TypeScript. | **bof** — utile ; à garder. |
| `@jupyter/eslint-plugin` | Règles propres à JupyterLab (imports paresseux, disposables). | **possible** — ne produit que des avertissements. |
| `prettier` | Mise en forme TS/CSS/JSON. | **non**. |
| `jest`, `@types/jest`, `@jupyterlab/testutils` | Tests unitaires TypeScript ; `testutils` fournit la configuration Babel/Jest adaptée à JupyterLab. | **non**. |
| `@types/react` | Types de React. | **non**. |
| `vscode-languageserver-protocol` (épinglé 3.17.5), `resolutions` : `lib0` | Correctifs de compatibilité : sans eux, `tsc` échoue sur des types de JupyterLab. | **non**. |

### Tests d'interface (`ui-tests/package.json`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `@jupyterlab/galata` | Pilote JupyterLab dans un navigateur pour les tests de bout en bout. | **non**. |
| `@playwright/test` | Automatisation du navigateur. | **non**. |

## 5. Déjà retiré

`mkdirp`, `rimraf`, `npm-run-all2`, `react-dom`, `yjs`, `@types/json-schema`, `@types/react-addons-linked-state-mixin`,
`eslint-plugin-prettier`, les cinq paquets `stylelint*`, la résolution `webpack`, `copier`, `jinja2-time`, `python-docx` (D-71) et
`pre-commit` (aucune configuration). Ce qu'il **ne faut pas** chercher à supprimer : `jupyter_server`, `vertica-python`, les modules
`@jupyterlab/*` qui portent une fonction visible, `react`, `typescript`, `jest`, `galata`/`playwright`.

Voir aussi : [synthèse](synthese.md) · [installation](installation.md).
