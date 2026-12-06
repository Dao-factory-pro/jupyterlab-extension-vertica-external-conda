#!/usr/bin/env bash
# Exécuté DANS le conteneur par `task lock` : régénère yarn.lock du dépôt monté dans /work.
# Variables attendues (posées par le Taskfile) : JVX_ENV.
# Jetons npm : transmis par l'environnement du shell (YARN_NPM_AUTH_TOKEN, ...), jamais écrits dans un fichier.
set -euo pipefail

if compgen -G "/etc/pki/ca-trust/source/anchors/*.pem" >/dev/null; then
  update-ca-trust
fi

source /opt/conda/etc/profile.d/conda.sh
cd /work

# Même environnement que le build (un seul environnement, AGENTS.md) : jlpm vient de jupyterlab, node de nodejs.
if conda env list | awk '{print $1}' | grep -qx "$JVX_ENV"; then
  conda env update -n "$JVX_ENV" -f environment.yml --prune
else
  conda env create -n "$JVX_ENV" -f environment.yml
fi
conda activate "$JVX_ENV"

# Le registre interne peut présenter des sommes de contrôle différentes de celles du registre public :
# on les met à jour au lieu d'échouer (comportement limité à cette régénération).
export YARN_CHECKSUM_BEHAVIOR="${YARN_CHECKSUM_BEHAVIOR:-update}"

# --mode=update-lockfile : résout les dépendances et écrit yarn.lock, sans lier ni installer node_modules.
jlpm install --mode=update-lockfile

echo "yarn.lock régénéré dans le dépôt monté. Vérifiez le diff (git diff yarn.lock) avant de committer."
