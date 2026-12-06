#!/usr/bin/env bash
# Exécuté DANS le conteneur par `task build` (D-C1).
# Variables attendues (posées par le Taskfile) : JVX_ENV, JVX_RECIPE, JVX_OUTPUT, JVX_CHANNELS.
set -euo pipefail

# Certificat d'entreprise monté : on le fait confiance au système (conda et pip le lisent ensuite).
if compgen -G "/etc/pki/ca-trust/source/anchors/*.pem" >/dev/null; then
  update-ca-trust
fi

source /opt/conda/etc/profile.d/conda.sh
cd /work

# Un seul environnement, celui de environment.yml (AGENTS.md) : créé une fois, puis mis à jour.
if conda env list | awk '{print $1}' | grep -qx "$JVX_ENV"; then
  conda env update -n "$JVX_ENV" -f environment.yml --prune
else
  conda env create -n "$JVX_ENV" -f environment.yml
fi
conda activate "$JVX_ENV"

channels=()
for c in $JVX_CHANNELS; do
  channels+=(-c "$c")
done

conda build "$JVX_RECIPE" --output-folder "$JVX_OUTPUT" \
  --override-channels "${channels[@]}" --no-anaconda-upload
conda index "$JVX_OUTPUT"

echo "Paquet(s) écrits dans $JVX_OUTPUT :"
find "$JVX_OUTPUT" \( -name '*.conda' -o -name '*.tar.bz2' \) | sort
