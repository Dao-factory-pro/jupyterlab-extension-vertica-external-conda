# Installation hors ligne (paquet conda)

Le paquet `jupyterlab_vertica_explorer-<version>-py_0.conda` ne déclare que les dépendances d'exécution : `jupyter_server`,
`vertica-python` et JupyterLab (D-C1). Sur une machine **sans accès à Internet**, il faut donc les mêmes paquets conda, déjà présents
sur la machine.

**Statut : procédure à valider (B19).** Piste retenue : préparer l'environnement sur une machine connectée, puis le transporter
(par exemple avec `conda-pack`, qui produit une archive de l'environnement complet), et l'installer sur la machine cible sans réseau.
Le paquet de l'extension reste le fichier `.conda` de la release, installé par `conda install <fichier>.conda` dans cet environnement.

Ce qui n'est **pas** couvert : un wheel pip « tout compris » (retiré, D-C1) et l'installation par `pip --no-index`.

Le module Python `kerberos` (lot 14) n'est pas une dépendance déclarée du paquet : il doit être présent dans l'environnement
(voir `environment.yml`, et la section Kerberos de [installation](installation.md)).
