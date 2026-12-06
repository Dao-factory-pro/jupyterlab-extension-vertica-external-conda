# Lot 10 — Repérage des zones cliquables, libellés et filtres de fichiers

- **Statut** : code livré ; à valider à l'écran (thèmes clair et sombre)
- **MVP** : non
- **Dépend de** : lots 3, 6, 7, 8 et 9
- **Règles transverses applicables** : RT-03, RT-13, RT-15

## Objectif

L'interface reste sobre et légère, mais l'utilisateur voit où il peut cliquer. Les boutons de fichiers portent des
libellés explicites et les sélecteurs de fichiers ne montrent que le bon type de fichier.

## Périmètre

### Inclus
- Repérage discret des éléments cliquables (boutons, lignes de l'arbre, résultats de recherche, entrées d'historique,
  colonnes de la boîte « Générer un SELECT », bascule aperçu/statistiques, retrait du schéma du filtre).
- Libellés : « Exporter en CSV » / « Export to CSV », « Ouvrir un script (.sql) », « Enregistrer le script (.sql) ».
- Filtre par extension des fichiers proposés à la lecture (SQL) et extension imposée à l'écriture (SQL, CSV).

### Exclus
- Nouvelle icône, nouvelle police, animation, changement de la mise en page ou des couleurs du thème JupyterLab.
- Boîte d'enregistrement avec liste de dossiers (le fichier reste écrit dans le répertoire courant, lot 9).

## Exigences

- **EXG-L10-01** — Tout bouton de l'extension est reconnaissable **sans survol** : bordure fine et fond du thème JupyterLab (aucune couleur en dur : les variables `--jp-*` suivent le thème clair ou sombre). Les boutons d'icône de l'en-tête du panneau gardent un fond neutre mais prennent la bordure au survol.
- **EXG-L10-02** — Au survol, un élément cliquable change visiblement (fond teinté de la couleur d'accent du thème ; bordure d'accent pour un bouton) et le curseur est une main. Les éléments désactivés ne réagissent pas.
- **EXG-L10-03** — Les lignes de liste cliquables (résultats de recherche, entrées d'historique) portent un indicateur discret « › » à droite, qui s'accentue au survol. Les lignes de l'arbre gardent leur flèche d'ouverture et reçoivent un liseré d'accent à gauche au survol.
- **EXG-L10-04** — Le focus clavier reste visible partout (contour d'accent), sans changement de comportement.
- **EXG-L10-05** — Le bouton d'export CSV s'appelle « Exporter en CSV » en français et « Export to CSV » en anglais. Dans l'éditeur SQL, le bouton qui charge un fichier s'appelle « Ouvrir un script (.sql) » (« Load a SQL script » en anglais) et celui qui l'enregistre « Enregistrer le script (.sql) » (« Save as SQL »).
- **EXG-L10-06** — Lire un fichier SQL : le sélecteur n'affiche que les **dossiers** et les fichiers dont l'extension est `.sql` (insensible à la casse) ; aucun autre fichier n'est proposé ni sélectionnable.
- **EXG-L10-07** — Enregistrer : l'extension du type est **imposée** (`.sql` pour une requête, `.csv` pour un export) et rappelée dans la boîte ; elle est ajoutée si elle manque, sans être doublée, quelle que soit la casse.
- **EXG-L10-08** — Chaque release contient, en plus du wheel de l'extension, un wheel « tout compris » (extension et toutes ses
  dépendances Python, hors Python et JupyterLab) pour Python 3.14 / Linux x86_64, installable sans réseau ; chaque dépendance y
  garde son `.dist-info` ; la désinstallation retire tout (D-57).

## Contrat

Pas de route nouvelle. Fonctions pures dans `src/files/names.ts` : `hasExtension(nom, ext)` et `extensionFilter(ext)` (filtre de
`FileDialog`). Styles dans `style/base.css`, uniquement des variables `--jp-*`.

## Critères d'acceptation

- **CA-L10-01** — `hasExtension` : `a.sql`, `A.SQL`, `a.b.Sql` acceptés ; `a.sql.txt`, `a.csv`, `sql`, `.sql` seul refusés (pas de nom).
- **CA-L10-02** — `extensionFilter('sql')` : un dossier est conservé, `x.sql`/`X.SQL` conservés, `x.csv`, `x.txt`, un carnet `x.ipynb`, un fichier sans extension sont écartés ; `withExtension` ne double pas l'extension (rappel CA-L9-02).
- **CA-L10-03** — Les libellés `exportCsv`, `sqlOpen`, `sqlSave` valent « Exporter en CSV », « Ouvrir un script (.sql) » et « Enregistrer le script (.sql) » en français ; « Export to CSV », « Load a SQL script » et « Save as SQL » en anglais ; l'aide du lot 0 emploie ces noms.
- **CA-L10-04** — Feuille de style : aucune couleur en dur (`#`, `rgb(`) dans les nouvelles règles ; les boutons ont une bordure, les éléments cliquables un état de survol et de focus (contrôle automatisé sur `style/base.css`, `tests/test_style_cliquable.py`).
- **CA-L10-06** — `tools/build_fat_wheel.py` : un seul `.dist-info` à la racine, les dépendances et leurs `.dist-info` sous `.data/purelib` ou `platlib`, dossiers `.data` fusionnés, `Requires-Dist` retirés, étiquette de plateforme, `RECORD` complet, doublons différents refusés (`tests/test_build_fat_wheel.py`) ; installation réelle sans réseau vérifiée par le workflow de release.
- **CA-L10-05** — Galata : les boutons « Exporter en CSV », « Ouvrir un script (.sql) » et « Enregistrer le script (.sql) » existent et fonctionnent comme au lot 9 ; le sélecteur de « Ouvrir un script (.sql) » ne montre pas un fichier `.txt` placé dans le même répertoire, mais montre le `.sql`.

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L10-01 à 03 | jest | non |
| CA-L10-04, CA-L10-06 | pytest | non |
| CA-L10-05 | e2e Galata (vrai serveur Jupyter, API simulée) | non |

## Questions ouvertes liées

Aucune. À valider à l'écran par l'utilisateur : le degré de discrétion des repères (clair et sombre).

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
