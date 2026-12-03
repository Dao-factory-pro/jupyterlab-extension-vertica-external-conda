# Produire une version

Cette copie n'a **pas de CI** : le paquet conda est construit à la main, **uniquement par conda** (D-C1).

1. Mettre à jour la version dans `package.json` (champ `version`, source de vérité) **et** dans `conda-recipe/meta.yaml`
   (`{% set version = ... %}`) : `tests/test_conda_only.py` échoue si elles diffèrent. Plus de pré-version (D-74) ; tant que la version
   commence par `0.`, la version est considérée comme une pré-version (voir Q-27 pour la 1.0).
2. Dans l'environnement conda de `environment.yml` : `make check` doit être vert.
3. Construire le paquet : `make package`. Le fichier est `dist/conda/noarch/jupyterlab_vertica_explorer-<version>-py_0.conda`
   (paquet « noarch », Python ≥ 3.12). Les dépendances d'exécution sont déclarées dans la recette et installées depuis les canaux conda.
4. Tester dans un environnement conda vierge :

   ```bash
   conda create -y -n essai -c ./dist/conda -c conda-forge "jupyterlab>=4.2,<5" "jupyterlab_vertica_explorer==<version>"
   conda run -n essai jupyter labextension list      # jupyterlab-vertica-explorer  enabled  OK
   conda run -n essai jupyter server extension list  # jupyterlab_vertica_explorer  enabled  OK
   ```

   Lancer l'import **hors du dépôt** (sinon Python importe les sources, sans le `_version.py` généré).
5. Calculer l'empreinte : `sha256sum dist/conda/noarch/*.conda > SHA256SUMS.txt`, puis transmettre le fichier `.conda` et `SHA256SUMS.txt`.
6. `CHANGELOG.md` à jour (section de la version) et `docs/synthese.md` à jour.

Une reconstruction de la même version doit incrémenter `build: number` dans `conda-recipe/meta.yaml`, sinon conda garde le paquet déjà installé.
Le wheel pip et le wheel « tout compris » n'existent pas dans cette copie (D-C1).

Voir aussi : [synthèse](docs/synthese.md) · [contribuer](CONTRIBUTING.md) · [installation](docs/installation.md).
