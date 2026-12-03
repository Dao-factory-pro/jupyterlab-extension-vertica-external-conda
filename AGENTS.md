# AGENTS.md — Règles de travail

Ce fichier s'adresse à tout agent (IA ou humain) qui travaille sur le dépôt.

## Principe SDD

La spécification fait foi. Le code, les tests et la documentation en découlent.

1. Travailler **un lot à la fois**, dans l'ordre du tableau de [`docs/synthese.md`](docs/synthese.md) (§ 7).
2. Avant de coder, lire : la fiche du lot, `docs/02-regles-transverses.md`,
   `docs/01-architecture.md` (section concernée), `docs/decisions.md`.
3. Chaque exigence (`EXG-Ln-xx`) et chaque critère d'acceptation (`CA-Ln-xx`)
   a un identifiant stable. Chaque CA doit être couvert par au moins un test
   dont le nom ou la docstring contient l'identifiant.
4. Écrire les tests des CA avant ou avec le code, jamais après coup en fin de lot.
5. Ne pas sortir du périmètre du lot. Une idée utile hors périmètre va dans
   `docs/questions-ouvertes.md`, pas dans le code.

## Si la spécification est ambiguë ou fausse

- Ne pas deviner en silence.
- Prendre l'hypothèse la plus prudente (lecture seule, limite basse, refus explicite).
- La noter dans `docs/questions-ouvertes.md` avec l'identifiant du lot.
- Si le comportement réel de Vertica contredit la fiche, corriger **la fiche**
  d'abord (avec la requête et le résultat observés), puis le code.

## Interdits

- Lire `/etc/odbc.ini`, ou lire le fichier de connexions ailleurs que dans
  `connection_file.py` (seul module autorisé, lecture seule ; D-48). Ne pas importer `verticapy`.
- Stocker, journaliser ou renvoyer au navigateur un mot de passe, un jeton ou un ticket. **Seule exception** : la boîte
  d'authentification (lot 14) envoie le mot de passe saisi au serveur, une fois, dans le corps de la requête ; il n'est ni conservé,
  ni journalisé, ni renvoyé, et ne passe jamais en argument de ligne de commande (`kinit` le reçoit par l'entrée standard).
- Ajouter un accès à Internet (URL externe, module réseau, téléchargement) dans le code livré : `jupyterlab_vertica_explorer/tests/test_aucun_reseau.py` le vérifie ; le serveur bloque en plus les adresses publiques
  (voir `docs/securite-reseau.md`). Le build conda (`make package`) télécharge depuis conda-forge et npm, hors du paquet livré (D-C1).
- Exécuter une requête qui n'a pas été construite par le backend de l'extension
  (pas de SQL libre venant du navigateur), **sauf l'éditeur SQL du lot 8** (D-45) : lectures en
  lecture seule, modifications confirmées sur une session d'écriture distincte.
- Ajouter une dépendance sans la déclarer dans `environment.yml` avec le groupe
  de fonctionnalités qui l'utilise.
- Créer un second environnement conda.

## Livrable d'un lot

Un lot est terminé quand :
- tous ses CA passent (tests unitaires, intégration sur Vertica réel si prévu, e2e si prévu) ;
- le linter et le typage passent ;
- la fiche du lot a son statut mis à jour (`à faire` → `terminé`) dans la fiche et dans le tableau du § 7 de `docs/synthese.md` ;
- les décisions prises en cours de route sont ajoutées à `docs/decisions.md` ;
- la synthèse `docs/synthese.md` est à jour (table des lots, zones d'ombre) et les schémas sont régénérés si le comportement qu'ils
  décrivent a changé (`python tools/build_schemas.py`) ; `pytest` et `make check` échouent si un schéma est périmé, si un lien est
  cassé ou si la synthèse oublie un document ;
- `docs/A-TESTER.md` est à jour (nouveaux tests réels à lancer, questions à confirmer ; ne jamais cocher une case sans retour de l'utilisateur) ;
- un commit par lot, message `lot N : titre` ; les corrections et la documentation hors lot : message court en français, à l'impératif.

## Conventions

- Python : `jupyterlab_vertica_explorer`, typage strict, `ruff` + `mypy`.
- TypeScript : strict, `eslint` + `prettier`, build via `jlpm`.
- Langue : documentation et libellés d'interface en français ; code et identifiants en anglais.
- Les libellés d'interface sont centralisés dans `src/labels.ts`, en français et en anglais (RT-16).

## Copie externe : règles propres à ce dépôt

Ce dépôt est la **copie externe épurée** du projet : il remplace l'ancienne branche d'intégration externe et n'a **aucun historique partagé**
avec le dépôt d'origine, qui reste la source de vérité du code. Les règles ci-dessus s'appliquent, sauf là où cette section les remplace.

### Épuration (à chaque mise à jour)

- Pas de CI GitHub (`.github/`), pas de fichier de licence (`LICENSE`), pas de `.copier-answers.yml`.
- `package.json` sans `homepage`, `bugs`, `license`, `author`, `repository` ; `pyproject.toml` sans `license` ni `license-files` ;
  le README ne renvoie à aucun dépôt et dit que la copie n'a pas de licence ; la recette conda n'a pas de lien `home`.
- Aucune référence au dépôt d'origine, à son propriétaire, à une session de travail ni à un agent : ni lien de session, ni ligne de
  signature ou de co-auteur dans les messages de commit, ni adresse de courriel de l'éditeur de l'agent (y compris dans
  `test_aucun_secret.py`).
- Contrôle avant tout push : rechercher dans l'arbre (`git grep -n -i`) l'adresse du dépôt d'origine, le nom de son propriétaire, les
  liens de session et les noms de l'agent et de son éditeur, tels que la personne qui publie les connaît ; il ne doit rester que du
  vocabulaire neutre (par exemple le lien de la documentation Galata dans `ui-tests/README.md`).

### Commits

- Identité `agent <noreply@example.invalid>`, message court en français, **sans** signature ni ligne de session (remplace la règle
  « un commit par lot » de « Livrable d'un lot »). Un commit par mise à jour, **au-dessus** de l'existant.
- Jamais de push forcé ni de réécriture d'historique.

### Build : conda uniquement (remplace le build Python)

- Le build Python (`pip install -e`, `python -m build`, wheel, wheel « tout compris », workflows de release) est **remplacé par un build
  conda** (D-C1) : `make package` construit `conda-recipe/` avec `conda-build`, `make install` l'installe dans l'environnement conda actif.
- `pip` n'est appelé que **dans** la recette (`pip install . --no-deps --no-build-isolation`) ; ni le `Makefile` ni la documentation ne l'appellent.
- La version de `conda-recipe/meta.yaml` est égale à celle de `package.json` ; `ruff` est appelé comme exécutable (c'est un exécutable
  dans conda, pas un module Python).
- À chaque synchronisation depuis le dépôt d'origine, **reporter le build conda** : ne pas réintroduire les fichiers de build Python
  (`tools/build_fat_wheel.py`, `pip install` dans le `Makefile`, `python -m build`) ; conserver `conda-recipe/`, le `Makefile`,
  `environment.yml` (avec `jupyter_server`, `conda-build`, `conda`), `RELEASE.md`, `tests/test_conda_only.py` et l'appel de `ruff`
  de `package.json` et de `test_socle.py`. `tests/test_conda_only.py` vérifie une partie de ces règles.

### Synchronisation depuis le dépôt d'origine

1. Prendre l'arbre du commit voulu de la source (`git archive`), sans son historique.
2. Remplacer l'arbre de ce dépôt, puis appliquer l'épuration et le build conda ci-dessus.
3. Contrôles dans l'environnement conda : `make check`, puis `make package` et le test d'installation de `RELEASE.md`.
4. Un commit au-dessus de l'existant, puis un push simple.
