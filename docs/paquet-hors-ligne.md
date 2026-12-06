# Wheel « tout compris » (installation sans Internet)

Chaque release contient **deux wheels** :

| Fichier | Contenu | Installation |
|---|---|---|
| `jupyterlab_vertica_explorer-<version>-py3-none-any.whl` | l'extension seule | `pip install` (les dépendances viennent de l'index) |
| `jupyterlab_vertica_explorer-<version>-1-cp314-cp314-manylinux_2_28_x86_64.whl` | l'extension **et toutes ses dépendances Python** | `pip install --no-index` (aucun accès réseau) |

Le second contient `jupyter_server`, `vertica-python` et tout ce qu'ils demandent (une soixantaine de paquets, dont
`tornado`, `pyzmq`, `pyyaml`…). **Non inclus** : Python lui-même et JupyterLab.

Comme il embarque des binaires, il ne s'installe que sur **Python 3.14, Linux x86_64 (glibc ≥ 2.28 : RHEL 8 et 9, Debian 10+,
Ubuntu 20.04+)** ; pip refuse de l'installer ailleurs. Hors de ce cas, utilisez le premier wheel.

## Installation sans droits sur l'environnement conda (`--user`)

À lancer avec le `python` de l'environnement qui exécute JupyterLab :

```bash
python --version                                              # 3.14.x attendu
python -c "import site; print(site.ENABLE_USER_SITE)"          # doit afficher True
python -m pip install --user --no-index ./jupyterlab_vertica_explorer-*-1-cp314-*.whl
python -c "import jupyterlab_vertica_explorer as m; print(m.__file__)"   # sous ~/.local/lib/python3.14/site-packages
```

Puis **redémarrer le serveur JupyterLab** (la partie serveur n'est chargée qu'au démarrage), et vérifier :

```bash
jupyter labextension list          # jupyterlab-vertica-explorer  enabled  OK
```

`jupyter server extension list` ne lit pas toujours `~/.local/etc/jupyter` : en cas de doute, regarder le journal de
démarrage (« jupyterlab_vertica_explorer | extension was successfully loaded ») ou la route
`/vertica-explorer/api/health` du serveur.

## Installation avec droits complets

```bash
python -m pip install --no-index ./jupyterlab_vertica_explorer-*-1-cp314-*.whl
```

## Précautions (à lire avant `--user`)

- Les dépendances sont installées **dans `~/.local`, qui passe avant l'environnement** : le `jupyter_server`, le
  `tornado`, etc. de ce wheel remplacent ceux de l'environnement pour ce Python. Ils sont récents et compatibles avec
  JupyterLab 4.2 à 4.x, mais ce sont ceux de la date de la release. Si un module de l'environnement s'en plaint, installez
  plutôt le premier wheel (`--user --no-deps`) avec les seules dépendances qui manquent (`vertica-python`, `six`,
  `python-dateutil`).
- `pip list` et `pip check` voient chaque dépendance comme un paquet séparé (leurs métadonnées sont conservées).
- Désinstaller : `python -m pip uninstall jupyterlab_vertica_explorer` **retire aussi toutes les dépendances embarquées**.
- Les scripts de commande des dépendances (`jupyter-server`, `jsonschema`…) ne sont pas créés : utiliser
  `python -m jupyter_server` si besoin ; la commande `jupyter` de l'environnement reste celle qui est utilisée.

## Construction

```bash
python -m build
python tools/build_fat_wheel.py --wheel dist/jupyterlab_vertica_explorer-<version>-py3-none-any.whl \
    --out dist --python-version 3.14
```

Fait par le workflow `Release`, qui installe ensuite le wheel **sans réseau dans un Python 3.14 vierge** (`pip check`,
extension serveur activée, désinstallation complète) avant de publier. Le contenu de chaque dépendance est rangé sous
`<extension>.data/purelib` ou `platlib` (pip l'installe à la racine de `site-packages`, avec son `.dist-info`).

## Authentification Kerberos

Le wheel « tout compris » **ne contient pas** le module Python `kerberos` (compilé, dépend de bibliothèques système). Sans lui, seule
l'authentification par mot de passe (LDAP) est essayée. Pour Kerberos : l'installer dans l'environnement (`environment.yml` le prévoit)
et vérifier `kinit` et `klist`. Voir [installation](installation.md#authentification-kerberos-et-ldap).

## Connexion Vertica et réglages

Fichier de connexions, variables d'environnement, langue : voir [installation](installation.md) (une seule description).

Voir aussi : [synthèse](synthese.md) · [RELEASE](../RELEASE.md).
