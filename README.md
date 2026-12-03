# jupyterlab-vertica-explorer

Extension JupyterLab 4 pour explorer une base Vertica depuis un panneau latéral : schémas, tables, vues, colonnes, prévisualisation,
génération de `SELECT`, statistiques, insertion des noms dans un notebook, et un éditeur SQL avec auto-complétion. Authentification
Kerberos et LDAP, aucune connexion vers Internet.

Projet conduit en **SDD (Spec-Driven Development)** : la spécification fait foi, le code la suit.

## Par où commencer

| Vous voulez… | Lisez |
|---|---|
| comprendre l'extension en dix minutes (schémas) | **[`docs/synthese.md`](docs/synthese.md)** |
| l'installer | [`docs/installation.md`](docs/installation.md) |
| développer ou lancer les tests | [`CONTRIBUTING.md`](CONTRIBUTING.md) |
| connaître les règles de travail (humain ou IA) | [`AGENTS.md`](AGENTS.md) |
| publier une version | [`RELEASE.md`](RELEASE.md) |
| savoir ce qui change | [`CHANGELOG.md`](CHANGELOG.md) |

La synthèse renvoie vers tout le reste : vision, architecture, règles, fiches de lot (`specs/`), suivi (à tester, questions ouvertes,
décisions).

## Installation (utilisateurs)

Une extension **déjà compilée** est fournie avec cette copie ;
l'installation tient en une commande `conda install` : voir [`docs/installation.md`](docs/installation.md).

## Développement

```bash
mamba env create -f environment.yml && mamba activate jupyterlab-vertica-explorer
make install      # paquet conda (conda-recipe/) construit et installé + jlpm install
make check        # lint, typage, tests, traçabilité, schémas à jour
jlpm build        # reconstruit le frontend après modification de src/
```

Détail (tests e2e, liens de développement) : [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licence

Cette copie ne contient pas de fichier de licence. Les dépendances JavaScript embarquées dans le paquet compilé sont listées avec leurs licences dans
`third-party-licenses.json` (dans le dossier de l'extension installée).
