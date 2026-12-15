# Lot 9 — Fichiers SQL, export CSV et historique

- **Statut** : code livré ; à valider en réel : écriture dans le répertoire courant, sélecteur de fichiers et historique conservé sur le serveur de production
- **MVP** : non
- **Dépend de** : lots 6, 7 et 8
- **Règles transverses applicables** : RT-03, RT-12, RT-13, RT-15, RT-16, RT-17

## Objectif

L'utilisateur enregistre ses requêtes dans des fichiers `.sql`, enregistre le résultat de l'aperçu, des statistiques et
d'une requête en CSV, retrouve ses 100 dernières requêtes dans un historique et charge un fichier SQL de plusieurs
requêtes dans l'éditeur. Tout est écrit **sur le disque du serveur Jupyter, dans le répertoire courant** de
l'explorateur de fichiers de JupyterLab : aucun téléchargement par le navigateur.

## Périmètre

### Inclus
- Boutons « Enregistrer » (requête), « CSV » (aperçu, statistiques, résultat SQL), « Ouvrir » (fichier SQL), « Historique ».
  Libellés renommés au lot 10 (EXG-L10-05) : « Sauvegarder en SQL », « Exporter en CSV » (« Export to CSV » en anglais), « Charger un script SQL ».
- Découpage d'un fichier SQL en instructions ; historique conservé dans l'espace de travail JupyterLab.

### Exclus
- Téléchargement par le navigateur, export Excel ou Parquet, export de **tout** le résultat côté serveur (seules les
  lignes affichées sont exportées).
- Historique des résultats (jamais conservés), synchronisation entre machines, partage de l'historique.
- Exécution automatique du contenu d'un fichier chargé.

## Exigences

- **EXG-L9-01** — Dans l'éditeur SQL, « Enregistrer » écrit **tout le texte** de l'éditeur dans un fichier `.sql` (UTF-8) du **répertoire courant de l'explorateur de fichiers** de JupyterLab (via l'API de contenus du serveur, sans téléchargement). Une boîte demande le nom, proposé sous la forme `requete_AAAAMMJJ-HHMMSS.sql` ; l'extension `.sql` est ajoutée si elle manque.
- **EXG-L9-02** — Un bouton « CSV » enregistre, de la même façon, en `.csv` : dans l'**aperçu**, les lignes affichées (y compris celles ajoutées par « Lignes suivantes ») ; dans les **statistiques** (objet ou requête), une ligne par colonne ; dans le **résultat d'une requête SQL**, les lignes affichées. Nom proposé `schema.objet_preview_AAAAMMJJ-HHMMSS.csv`, `schema.objet_stats_….csv`, `requete_result_….csv` ou `requete_stats_….csv`.
- **EXG-L9-03** — Règles communes d'écriture : le nom est validé (non vide, 150 caractères au plus, ni `/` ni `\`, ni `..`, ni caractère de contrôle, ne commence pas par un point) ; **un fichier existant n'est jamais écrasé** (le nom reçoit un suffixe `-1`, `-2`… et la notification le dit) ; la notification donne le chemin écrit ; une erreur du serveur (droits, disque) est affichée avec son message ; annuler la boîte n'écrit rien.
- **EXG-L9-04** — Format CSV : UTF-8 sans BOM, séparateur virgule, fin de ligne `\n`, une ligne d'en-tête ; un champ est entouré de guillemets s'il contient une virgule, un guillemet (doublé), un retour à la ligne ou commence/finit par une espace ; `NULL` = champ vide ; booléens `true`/`false` ; valeurs telles que les sérialise le serveur (RT-12 : décimaux en texte, dates ISO 8601, binaires en hexadécimal). Les valeurs **tronquées** par le serveur (1 000 caractères) restent tronquées et la notification en donne le nombre. Statistiques : en-têtes stables `column,type,family,non_null,nulls,null_rate,distinct,min,max,avg,stddev,min_length,max_length,trues,falses` (`null_rate` entre 0 et 1, point décimal).
- **EXG-L9-05** — **Historique** : l'éditeur SQL garde les **100 dernières requêtes exécutées** (texte et heure uniquement, **jamais** les résultats), la plus récente d'abord ; deux exécutions consécutives du même texte n'en font qu'une ; une requête plus longue que 100 000 caractères n'y entre pas. Il est **partagé entre les onglets SQL** et conservé dans l'espace de travail JupyterLab (`IStateDB`) entre deux rechargements.
- **EXG-L9-06** — Le bouton « Historique » ouvre la liste (heure, début de la requête sur une ligne), avec un champ de recherche (sous-chaîne, insensible à la casse) ; cliquer une entrée la **rappelle dans l'éditeur** sans l'exécuter ; « Effacer l'historique » demande une confirmation. Si le texte de l'éditeur n'est pas vide, n'est pas déjà dans l'historique et va être remplacé (rappel ou chargement de fichier), **il y est ajouté d'abord** : rien n'est perdu.
- **EXG-L9-07** — « Ouvrir » affiche le sélecteur de fichiers de JupyterLab (fichiers du serveur) ; le texte est découpé en instructions (`;` hors chaînes `'…'`, `$$…$$`, identifiants `"…"` et commentaires `--`, `/* */` ; instructions vides ou réduites à des commentaires ignorées) ; la **dernière** instruction est placée dans l'éditeur et les **précédentes** dans l'historique, dans l'ordre du fichier (l'avant-dernière est donc la plus récente de l'historique). Un fichier à une seule instruction la place dans l'éditeur. Rien n'est exécuté. Fichier vide, sans instruction ou de plus de 1 000 000 de caractères : message, rien n'est modifié. *(Le chargement ne passe plus par l'historique : EXG-L11-10.)*
- **EXG-L9-08** — Aucune des fonctions ci-dessus n'envoie de données à un service externe ; l'historique n'est jamais écrit dans les journaux du serveur et le texte des requêtes n'est jamais inclus dans un message d'erreur d'écriture.
- **EXG-L9-13** — **Titre de l'onglet SQL** (E-03, D-107) : après « Enregistrer le script » ou « Ouvrir un script », l'onglet prend le **nom du fichier sans `.sql`** (info-bulle : le chemin). Si un autre onglet SQL porte déjà ce titre, un numéro est ajouté (`requete (2)`). Seul le titre est concerné : il n'est pas conservé après un redémarrage, et le nom du fichier est déjà rendu unique à l'enregistrement.
- **EXG-L9-14** — **Export CSV contrôlé** (E-05, D-111) : avant d'écrire un CSV (aperçu, statistiques, résultat SQL), les données sont analysées (`analyzeCsv`). Un **risque** est détecté si un champ contient un retour à la ligne, un caractère de contrôle (ou U+2028/2029/0085) ou le séparateur ; les guillemets seuls ne sont pas un risque (ils sont doublés). Selon le réglage `csvAsk` (`risk` par défaut, `always`, `never`), une boîte « Export CSV : vérification » s'ouvre alors **avant** le choix du nom, avec le nombre de champs concernés et un séparateur absent des données (proposé) ; l'utilisateur choisit : **séparateur** (`,` `;` tabulation `|`), **tout entre guillemets**, **retours à la ligne et caractères de contrôle** (gardés entre guillemets, supprimés, remplacés par une espace, par `\n`/`\r` littéraux, par un code HTML `&#10;` ou URL `%0A`). Le fichier est toujours en UTF-8 **sans BOM** (option retirée, D-124). Sans risque, ou avec `never`, le fichier est écrit avec les valeurs par défaut des réglages `csvDelimiter`, `csvQuoteAll`, `csvSpecial`, `csvBom` (défauts : `,`, non, garder, non : format d'EXG-L9-04 inchangé). Annuler la boîte n'écrit rien. Un lecteur CSV de contrôle (`parseCsv`, `roundTrips`) relit le texte produit.

## Contrat

Aucune route nouvelle : écriture et lecture par l'API de contenus de Jupyter Server (`PUT/GET /api/contents/<chemin>`, déjà
authentifiée et limitée à la racine du serveur). Clé d'état : `vertica-explorer:sqlHistory` = liste de `{sql, at}` (`at` en
millisecondes), au plus 100 éléments.

## Critères d'acceptation

- **CA-L9-01** — CSV : champs à virgule, guillemet, retour à la ligne et espaces en bordure correctement cités ; `null` vide ; booléens ; nombres ; ligne d'en-tête ; aperçu, résultat SQL et statistiques (en-têtes stables, `null_rate` décimal) (EXG-L9-04).
- **CA-L9-02** — Noms : valides acceptés ; vide, `a/b`, `a\b`, `..`, `.cache`, 151 caractères, contrôle refusés ; `.sql` / `.csv` ajouté si absent, pas doublé ; nom proposé conforme au format (EXG-L9-01, 02, 03).
- **CA-L9-03** — Nom unique : si `x.csv` existe, `x-1.csv` ; si `x-1.csv` existe aussi, `x-2.csv` ; jamais d'écrasement (EXG-L9-03).
- **CA-L9-04** — Découpage : `;` dans `'a;b'`, `"a;b"`, `$$a;b$$`, `-- a;b`, `/* a;b */` ignorés ; instructions vides et commentaires seuls ignorés ; `;` final et espaces retirés ; ordre conservé (EXG-L9-07).
- **CA-L9-05** — Historique : plafond de 100 (les plus anciennes sortent), doublon consécutif fusionné, plus récent d'abord, texte trop long refusé, recherche insensible à la casse, effacement, persistance (écriture puis relecture), rechargement d'un état invalide ignoré (EXG-L9-05, 06).
- **CA-L9-06** — Rappel et chargement : le texte remplacé est ajouté à l'historique s'il est non vide et absent ; un fichier de N instructions met la dernière dans l'éditeur et N−1 dans l'historique dans l'ordre ; plus de 100 instructions : les 100 dernières seulement ; fichier sans instruction : rien ne change (EXG-L9-06, 07).
- **CA-L9-07** — Galata : « Enregistrer » écrit le texte de l'éditeur dans un fichier `.sql` du répertoire courant (vérifié sur le disque du serveur), sans téléchargement ; un second enregistrement du même nom crée un fichier suffixé et ne modifie pas le premier (EXG-L9-01, 03).
- **CA-L9-08** — Galata : « CSV » dans l'aperçu (après « Lignes suivantes »), les statistiques et le résultat SQL écrit un fichier dont le contenu correspond aux lignes affichées / aux colonnes ; aucun événement de téléchargement du navigateur (EXG-L9-02).
- **CA-L9-09** — Galata : exécuter deux requêtes les place dans l'historique (la plus récente d'abord), le rappel d'une entrée remplace le texte sans l'exécuter, la recherche filtre, « Effacer » demande confirmation ; l'historique survit au rechargement de la page et est partagé par deux onglets SQL (EXG-L9-05, 06).
- **CA-L9-10** — Galata : « Ouvrir » sur un fichier de trois instructions met la troisième dans l'éditeur et les deux premières dans l'historique ; un fichier sans instruction affiche un message (EXG-L9-07). *(Remplacé par CA-L11-12.)*
- **CA-L9-11** — Les libellés (boutons, boîtes, notifications, aide) existent en français et en anglais ; l'aide du lot 0 mentionne ces fonctions (EXG-L0-08, EXG-L0-11).
- **CA-L9-12** — `tabNameOf` donne le nom sans `.sql` (casse ignorée, dossiers retirés) ; Galata : après l'enregistrement de `ma_requete`, l'onglet s'appelle `ma_requete` ; deux onglets au même titre reçoivent `(2)` (EXG-L9-13).
- **CA-L9-13** — `analyzeCsv` compte les champs à retour à la ligne / contrôle et ceux qui contiennent le séparateur, propose un séparateur absent des données, et ne signale pas un risque pour un guillemet seul ; `buildCsv` applique séparateur, `quoteAll`, les six traitements des caractères spéciaux (jamais de BOM, D-124) ; `parseCsv` relit le texte produit et `roundTrips` est vrai pour toutes les options ; avec les options par défaut le résultat est identique à `toCsv` (EXG-L9-14).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L9-01 à 06, 11, 13 | jest | non |
| CA-L9-07 à 10 | e2e Galata (vrai serveur Jupyter, API simulée) | non |

## Questions ouvertes liées

Q-18 — l'historique est conservé dans l'espace de travail JupyterLab (fichier sur le serveur) : faut-il l'interdire ou le
chiffrer si des requêtes contiennent des valeurs sensibles ? (Retenu par défaut : conservé, avec « Effacer l'historique ».)

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
