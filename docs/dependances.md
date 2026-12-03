# Bibliothèques de premier niveau (npm et Python)

Ce document liste **uniquement ce que le projet déclare lui-même** (`package.json`, `ui-tests/package.json`, `pyproject.toml`,
`environment.yml`), pas leurs dépendances. Pour chacune : à quoi elle sert, et si on peut raisonnablement s'en passer.
Les constats viennent d'une lecture du code (`grep` des imports). Une partie des retraits a été **appliquée et vérifiée** dans la
version `0.5.1-beta.1` (voir § 6) ; le reste est resté en l'état, avec la raison.

Légende de la colonne « Se passer de… » : **non** = indispensable ; **possible** = gain réel, effort faible ; **bof** = faisable
mais le gain ne justifie pas l'effort ou le risque.

## 1. Python — exécution (installées chez l'utilisateur)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `jupyter_server` (>=2.13) | Serveur hôte : les routes `/vertica-explorer/api/…` sont des handlers Jupyter (authentification, jeton, XSRF, `tornado`). | **non** — c'est la plate-forme de l'extension. |
| `vertica-python` (>=1.3) | Pilote Vertica : connexion, curseurs, annulation, TLS, Kerberos (`kerberos_service_name`). | **non** — le remplacer (ODBC, protocole à la main) coûterait bien plus cher que la dépendance. |
| `tornado` (importé directement, non déclaré) | Handlers HTTP. Arrive avec `jupyter_server`. | Rien à retirer ; on peut la déclarer explicitement pour être honnête (une ligne). |
| `kerberos` / `pykerberos` (lot 14, facultatif) | Module exigé par `vertica-python` pour l'authentification GSSAPI. Absent du wheel « tout compris ». | **non** si Kerberos est voulu ; sinon on ne l'installe pas (le mot de passe LDAP marche sans). |

Tout le reste du code serveur n'utilise que la bibliothèque standard (`re`, `dataclasses`, `subprocess` pour `kinit`/`klist`,
`configparser` pour le fichier de connexions, etc.). Le projet est déjà minimal côté exécution : **rien à supprimer ici**.

## 2. Python — développement et tests (`pyproject.toml`, extras `dev` et `test`, et `environment.yml`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `jupyterlab` (>=4) | Hôte de l'extension ; nécessaire pour construire et lancer. | **non**. |
| `jupyter-builder` | Construit l'extension frontend (`jupyter-builder build`). | **non** (remplacé par rien de plus simple). |
| `hatchling`, `hatch-jupyter-builder`, `hatch-nodejs-version` | Construction du paquet (recette conda) ; la version est lue dans `package.json`. | **non** (chaîne de build standard des extensions). `hatch-nodejs-version` est le seul « luxe » : on pourrait écrire la version à la main dans deux fichiers, mais on perdrait la source unique. |
| `pytest` | Lanceur de tests. | **non**. |
| `pytest-jupyter[server]` | Fournit `jp_fetch`, `jp_web_app` : tests des routes sans lancer de vrai serveur. | **non** (sinon réécrire ce harnais). |
| `pytest-asyncio` | Tests `async`. | **non** tant que `pytest-jupyter` le demande. |
| `pytest-cov`, `coverage` | Mesure de couverture. | **possible** — non utilisées par `make`/CI ; retirer des extras, à rajouter le jour où on veut un seuil. |
| `python-docx` | **Retiré** (D-71) : il produisait `docs/synthese-spec.docx`, remplacé par `docs/synthese.md` et des schémas SVG sans dépendance. | fait |
| `verticapy` | Test **facultatif** de parité du fichier de connexions (CA-L1-18). | **possible** — figer la parité dans des cas de test écrits à la main (entrées/sorties attendues) ; le test ne dépendrait plus d'un paquet lourd qui n'est de toute façon pas toujours installé. |
| `ruff`, `mypy` | Lint/format et typage Python (`environment.yml`). | **ruff : non** (un seul outil pour lint + format). **mypy : bof** — il attrape de vrais défauts ; à garder tant que le code serveur grossit. |
| `pre-commit` | Crochets git. | **possible** — redondant avec `make check` ; à retirer si personne ne l'active. |
| `copier`, `jinja2-time` | Génération initiale du squelette (lot 0). | **possible, recommandé** — usage unique, déjà fait ; les retirer d'`environment.yml`. |
| `nodejs` | Construction du frontend (`jlpm`). | **non**. |
| `krb5` (système/conda) | Fournit `kinit` et `klist` pour le lot 14. | **non** si Kerberos est voulu. |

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
| `react-dom` | Déclarée mais **jamais importée** dans `src/` (JupyterLab la fournit). | **possible** — la retirer de `package.json` si la construction passe. |

## 4. npm — développement et tests (`devDependencies`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `typescript` | Compilation et typage. | **non**. |
| `@jupyter/builder` | Construction de l'extension (rspack). | **non**. |
| `eslint`, `@eslint/js`, `typescript-eslint`, `globals` | Lint TypeScript. | **bof** — utile ; à garder. |
| `@jupyter/eslint-plugin` | Règles propres à JupyterLab (imports paresseux, disposables). | **possible** — ne produit aujourd'hui que des avertissements ; se retire avec sa ligne de configuration. |
| `eslint-config-prettier`, `eslint-plugin-prettier` | Évite le conflit ESLint/Prettier. | **possible** — lancer `prettier --check` séparément suffit (`eslint-plugin-prettier` est le plus inutile). |
| `prettier` | Mise en forme TS/CSS/JSON. | **non** (norme de fait). |
| `stylelint`, `stylelint-config-standard`, `stylelint-config-recommended`, `stylelint-csstree-validator`, `stylelint-prettier` | Lint d'**une seule feuille CSS** (`style/`). | **possible, recommandé** — cinq paquets pour un fichier ; Prettier suffit à la mise en forme. |
| `jest`, `@types/jest`, `@jupyterlab/testutils` | Tests unitaires TypeScript (245 tests) ; `testutils` fournit la configuration Babel/Jest adaptée à JupyterLab. | **non** (réécrire cette configuration est pénible). |
| `rimraf` | Supprime `lib/`, `labextension/`… dans les scripts `clean:*`. | **possible** — `node -e "fs.rmSync(…,{recursive:true,force:true})"`, ou `git clean`. |
| `mkdirp` | **Aucun usage** dans les scripts. | **possible, recommandé** — reste du gabarit, à supprimer. |
| `npm-run-all2` | Seul usage : `run-p` dans le script `watch`. | **possible** — lancer les deux processus à la main ou avec `&`. |
| `@types/json-schema`, `@types/react-addons-linked-state-mixin` | Types hérités du gabarit. | **possible** — à retirer ; `tsc` dira si l'un manque. |
| `vscode-languageserver-protocol` (épinglé), `yjs` | Épinglages hérités du gabarit pour que la compilation résolve certains types de JupyterLab. Aucun import dans `src/`. | **possible, à tester** — retirer et compiler ; si `tsc` se plaint, les remettre. |
| `resolutions` : `lib0`, `webpack` | Versions imposées pour éviter un conflit de dépendances. | **à tester** — `webpack` est probablement obsolète (la construction passe par rspack) ; `lib0` accompagne `yjs`. |

### Tests d'interface (`ui-tests/package.json`)

| Paquet | Rôle | Se passer de… |
|---|---|---|
| `@jupyterlab/galata` | Pilote JupyterLab dans un navigateur pour les tests de bout en bout (88 scénarios). | **non** — c'est la couche qui rend ces tests praticables. |
| `@playwright/test` | Automatisation du navigateur. | **non**. |

## 5. Proposition

Ordre conseillé, du plus sûr au plus discutable ; un lot de nettoyage, vérifié à chaque étape par `make check`, `pytest` et les
tests e2e :

1. **Sans risque, tout de suite** : retirer `mkdirp`, `@types/react-addons-linked-state-mixin`, `@types/json-schema`, `react-dom`
   (non importée), `copier` et `jinja2-time`. Environ 6 lignes.
2. **Feuille CSS** : supprimer les 5 paquets `stylelint*` et le script `stylelint` ; Prettier couvre le CSS.
3. **Épinglages du gabarit** : essayer sans `yjs`, `vscode-languageserver-protocol` ni les `resolutions` (`lib0`, `webpack`).
4. **Scripts** : `rimraf` et `npm-run-all2` → commandes Node ou shell.
5. **Python de test** : `pytest-cov`/`coverage` hors des extras ; `verticapy` remplacé par des cas de test écrits à la main.
6. **`pre-commit`** : reste à décider (redondant avec `make check`). `python-docx` est retiré (D-71).

Ce qu'il **ne faut pas** chercher à supprimer : `jupyter_server`, `vertica-python`, les modules `@jupyterlab/*` qui portent une
fonction visible, `react`, `typescript`, `jest`, `galata`/`playwright`. Les remplacer coûterait plus que la dépendance.

Estimation : les étapes 1 à 5 retirent une vingtaine de paquets de premier niveau (surtout du lint et du gabarit) sans toucher au
comportement ni au contenu du paquet livré (les dépendances d'exécution ne changent pas).

## 6. Bilan de l'allègement (0.5.1-beta.1, branche `chore/allegement-dependances`)

Vérifié : `jlpm build:prod`, lint, 245 tests jest, 289 tests pytest, e2e (arbre, SQL, authentification).

**Retiré (sans effet sur le comportement)** : `mkdirp`, `rimraf`, `npm-run-all2`, `react-dom`, `yjs`, `@types/json-schema`,
`@types/react-addons-linked-state-mixin`, `eslint-plugin-prettier` (remplacé par `eslint-config-prettier` seul, Prettier est
lancé à part), les cinq paquets `stylelint*` et sa configuration, la résolution `webpack`, ainsi que `copier` et `jinja2-time`
d'`environment.yml`. Les scripts `clean:*` et `watch` n'utilisent plus que Node et le shell. `yarn.lock` perd environ 1 200 lignes.

**Essayé et remis (nécessaire)** : `vscode-languageserver-protocol` (épinglé 3.17.5) et la résolution `lib0` : sans eux, `tsc` échoue
sur des types de JupyterLab (`Uint8Array is not generic`, module introuvable). Ce sont des correctifs de compatibilité, pas des
reliquats.

**Gardé malgré la proposition** : `pytest-cov` et `coverage` (la CI lance `pytest --cov`, `.github/workflows/build.yml`) ;
`verticapy` (test de parité facultatif, ignoré s'il est absent : rien ne force à l'installer) ; `pre-commit`
(décision à prendre) ; `@jupyter/eslint-plugin` (avertissements seulement, mais utiles).

Voir aussi : [synthèse](synthese.md) · [installation](installation.md).
