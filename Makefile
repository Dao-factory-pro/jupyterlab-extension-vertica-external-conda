.PHONY: check install test package

# Build et installation par conda uniquement (D-C1). L'environnement est celui de environment.yml :
#   mamba env create -f environment.yml && mamba activate jupyterlab-vertica-explorer
CONDA_OUT ?= dist/conda

# Paquet conda de l'extension (frontend compilé + Python) dans $(CONDA_OUT)
package:
	conda build conda-recipe --output-folder $(CONDA_OUT) -c conda-forge --no-anaconda-upload
	conda index $(CONDA_OUT)

# Installe le paquet construit dans l'environnement actif (sans pip)
install: package
	conda install -y --offline -c ./$(CONDA_OUT) -c conda-forge --force-reinstall jupyterlab_vertica_explorer
	jlpm install

# Linters, typage et tests (EXG-L0-05)
check:
	jlpm check

test:
	python -m pytest -q
	jlpm test
