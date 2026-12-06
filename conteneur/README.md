# Build du paquet conda dans un conteneur

Le `Taskfile.yml` (à la racine) construit le paquet conda dans une image Red Hat UBI 9 qui contient Miniforge.
Le dépôt, la configuration conda et pip de votre poste, et les environnements sont **montés** dans le conteneur.

## Prérequis

- `task` (go-task) sur le poste.
- Podman (et Buildah pour l'image). Docker fonctionne aussi : `JVX_ENGINE=docker`.
- Un accès à l'image `registry.access.redhat.com/ubi9/ubi` et à l'URL de Miniforge, ou des équivalents internes (voir plus bas).

## Première utilisation

```bash
cp .env.build.example .env.build      # puis éditez .env.build
export YARN_NPM_REGISTRY_SERVER=…     # si le registre npm est interne
export YARN_NPM_AUTH_TOKEN=…          # jeton : jamais dans un fichier
task image                             # construit l'image (une fois)
task build                             # construit le paquet conda
```

Le paquet arrive dans `$JVX_REPO_DIR/dist/conda/`. Un `conda index` est fait.

## Commandes

| Commande | Effet |
|---|---|
| `task build` | Construit le paquet conda (crée ou met à jour l'environnement `JVX_ENV_NAME`) |
| `task lock` | Régénère `yarn.lock` de `JVX_REPO_DIR` (`jlpm install --mode=update-lockfile`, registre et jeton lus dans le shell). Le diff est à relire puis à committer |
| `task shell` | Ouvre un shell `bash` dans le conteneur, environnement conda activé |
| `task image` | Reconstruit l'image |
| `task reset-env` | Supprime les environnements gardés dans le volume (repart de zéro) |

## Variables (`.env.build`)

| Variable | Obligatoire | Rôle |
|---|---|---|
| `JVX_REPO_DIR` | oui | Dépôt à construire ; doit contenir `conda-recipe/` et `environment.yml` |
| `JVX_CONDARC` | oui | Fichier de configuration conda de votre poste, monté en `/root/.condarc` |
| `JVX_PIP_CONF` | oui | Fichier pip de votre poste, monté en `/etc/pip.conf` |
| `JVX_CA_BUNDLE` | non | Certificat PEM de l'entreprise, ajouté à la confiance du système |
| `JVX_CHANNELS` | non | Canaux conda, séparés par des espaces ; défaut `conda-forge` |
| `JVX_ENGINE` | non | `podman` (défaut) ou `docker` |
| `JVX_UBI_IMAGE` | non | Image de base ; défaut UBI 9 |
| `JVX_MINIFORGE_URL` | non | Installateur Miniforge ; défaut : dernière version sur GitHub |
| `JVX_ENV_NAME` | non | Nom de l'environnement conda ; défaut `jupyterlab-vertica-explorer` |
| `JVX_RECIPE`, `JVX_OUTPUT_SUBDIR` | non | Chemins de la recette et de la sortie |
| `JVX_IMAGE`, `JVX_CONTAINER`, `JVX_VOLUME` | non | Noms de l'image, du conteneur et des volumes |

Jetons npm (`YARN_NPM_AUTH_TOKEN`, `YARN_NPM_AUTH_IDENT`) et registre (`YARN_NPM_REGISTRY_SERVER`) se lisent dans **votre shell** :
ils sont transmis au conteneur sans être écrits dans un fichier.

## Points à connaître

- **Recette** : `conda build` ne transmet pas votre environnement au script de build. Dans `conda-recipe/meta.yaml`, ajoutez
  `build: script_env:` avec `YARN_NPM_REGISTRY_SERVER`, `YARN_NPM_AUTH_TOKEN`, `YARN_NPM_AUTH_IDENT` et `NODE_EXTRA_CA_CERTS`
  si `jlpm install` doit atteindre votre registre.
- **Version** : `version:` dans la recette doit être identique à `package.json`.
- **SELinux** : les dépôts sont montés avec `:Z`. Si `task build` répond « Permission denied » sur `JVX_CONDARC` ou `JVX_PIP_CONF`,
  copiez ces fichiers dans un dossier privé (par exemple `~/jvx-conf/`) et renseignez ces copies.
- **Environnements** : ils sont gardés dans les volumes `jvx-envs` et `jvx-pkgs`. Un nouveau build les met à jour. Un seul
  environnement est utilisé, celui de `environment.yml` (AGENTS.md).
- **Sortie** : le conteneur écrit dans votre dépôt ; les fichiers appartiennent à votre utilisateur.
