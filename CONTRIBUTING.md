# Contribuer

Avant de commencer : lire [`AGENTS.md`](AGENTS.md) (règles de travail) et la [synthèse](docs/synthese.md) (vue d'ensemble).

## Installation pour développer

Prérequis : Python ≥ 3.12 et Node.js ≥ 22.12 (le plus simple : l'environnement conda du dépôt).

```bash
mamba env create -f environment.yml && mamba activate jupyterlab-vertica-explorer
make install          # pip install -e ".[dev,test]" + jlpm install
```

`jlpm` est le yarn de JupyterLab ; `yarn` ou `npm` conviennent aussi.

Lier l'extension de développement à JupyterLab (une seule fois) :

```bash
jupyter-builder develop . --overwrite
jupyter server extension enable jupyterlab_vertica_explorer
```

## Boucle de travail

```bash
jlpm build            # à refaire après chaque modification de src/
jupyter lab           # lancer JupyterLab avec l'extension
# ou, pour reconstruire automatiquement à chaque enregistrement :
jlpm watch            # dans un terminal ; jupyter lab dans un autre, puis recharger la page
```

Après un `pip install -e .`, relancer `jupyter-builder develop . --overwrite` : l'installation recopie le dossier compilé.

## Les contrôles

`make check` (= `jlpm check`) lance, dans l'ordre : lint et formatage du TypeScript, tests jest, `ruff`, `mypy`, `pytest`, traçabilité des
critères d'acceptation, et vérification des schémas.

| Quoi | Commande |
|---|---|
| Tests Python | `python -m pytest -q` |
| Tests TypeScript | `jlpm test` |
| Lint Python | `python -m ruff check . && python -m ruff format --check .` |
| Typage Python | `python -m mypy jupyterlab_vertica_explorer tools` |
| Traçabilité (chaque `CA-Ln-xx` d'un lot terminé a un test) | `python tools/check_traceability.py` |
| Schémas de la documentation | `python tools/build_schemas.py` (régénère) ou `--check` |

### Tests d'interface (Galata / Playwright)

JupyterLab doit tourner sur `http://localhost:8888`, sans authentification, avec l'extension reconstruite **et** réinstallée
(`jlpm build` puis `pip install -e .`).

```bash
cd ui-tests
jupyter lab --config jupyter_server_test_config.py &      # ajouter --allow-root si besoin
jlpm playwright test
```

Variable optionnelle `PW_CHROMIUM_PATH` : chemin d'un Chromium déjà installé. Les tests utilisent une **API simulée** (jamais un vrai
Vertica). Détail : [`ui-tests/README.md`](ui-tests/README.md) (en anglais, issu du modèle d'extension).

### Tests contre un vrai Vertica

`pytest -m integration --vertica-connection NOM_DE_LA_CONNEXION` : voir la [stratégie de tests](docs/03-strategie-tests.md).

## Documentation

La documentation est en français ; la méthode et le plan sont dans la [synthèse](docs/synthese.md). `pytest` vérifie que les schémas
sont à jour, que les liens relatifs existent et que la synthèse renvoie vers chaque document. Si le comportement décrit par un schéma
change, modifier `tools/build_schemas.py` puis le relancer.

## Authentification des routes

Chaque méthode de chaque handler porte `@tornado.web.authenticated`, ou, pour une route publique, `@allow_unauthenticated` /
`@ws_authenticated` (`jupyter_server.auth.decorator`). Le workflow `build` le vérifie avec `python .github/scripts/check_auth.py`.

## Désinstaller l'environnement de développement

```bash
jupyter server extension disable jupyterlab_vertica_explorer
pip uninstall jupyterlab_vertica_explorer
```

En mode développement, supprimer aussi le lien symbolique `jupyterlab-vertica-explorer` créé par `jupyter-builder develop` : le dossier
`labextensions` est indiqué par `jupyter labextension list`.

## Publier

Voir [`RELEASE.md`](RELEASE.md).
