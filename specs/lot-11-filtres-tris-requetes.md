# Lot 11 — Filtres et tris des tableaux, éditeur SQL à plusieurs requêtes

- **Statut** : code livré ; à valider en réel
- **MVP** : non
- **Dépend de** : lots 6, 7, 8, 9 et 10
- **Règles transverses applicables** : RT-03, RT-12, RT-13, RT-15

## Objectif

L'utilisateur filtre et trie chaque colonne des tableaux de résultats (aperçu, résultat SQL, statistiques) pour explorer
l'échantillon affiché, et écrit plusieurs requêtes dans l'éditeur SQL en lançant celle qu'il veut.

## Périmètre

### Inclus
- Une zone de filtre (saisie libre avec auto-complétion) et un tri sur chaque colonne des trois tableaux.
- Éditeur SQL : plusieurs requêtes séparées par `;`, choix de la requête lancée, chargement d'un fichier sans passer
  par l'historique.

### Exclus
- Tout filtre ou tri **côté serveur** : ils ne portent que sur les lignes déjà en mémoire (l'échantillon), jamais sur la table.
- Tri sur plusieurs colonnes, filtres enregistrés, expressions régulières.
- Exécution de plusieurs requêtes en une fois (une exécution = une requête).

## Exigences

- **EXG-L11-01** — Sous l'en-tête de chaque colonne du tableau de l'aperçu, du résultat SQL et des statistiques, une zone de saisie libre filtre les lignes ; vide = pas de filtre. Les filtres de plusieurs colonnes se **combinent** (ET). Le filtrage est **local** : il porte uniquement sur les lignes en mémoire (l'échantillon) et ne lance aucune requête. Le nombre de lignes montrées (« n sur N ») est affiché dès qu'un filtre est actif.
- **EXG-L11-02** — Syntaxe d'un filtre : un texte = la valeur **contient** ce texte (sans tenir compte de la casse) ; `=texte` = égal ; `!texte` = ne contient pas ; `>`, `>=`, `<`, `<=` suivis d'une valeur = comparaison (numérique si les deux côtés sont des nombres, sinon ordre alphabétique, ce qui convient aux dates ISO) ; `NULL` = valeur absente, `!NULL` = valeur présente ; `a|b` = l'une ou l'autre des conditions. Une valeur NULL ne correspond à aucun filtre de texte (sauf `NULL`).
- **EXG-L11-03** — **Auto-complétion** : en saisissant, la zone propose des valeurs de la colonne prises dans l'échantillon (au plus 50, les plus fréquentes d'abord, celles qui contiennent le texte saisi) et `NULL` si la colonne en contient ; en choisir une remplit la zone.
- **EXG-L11-04** — **Tri** : un clic sur le nom d'une colonne trie croissant, un second décroissant, un troisième annule ; une seule colonne triée à la fois ; indicateur ▲ / ▼ et `aria-sort`. Tri numérique pour les colonnes numériques, sinon ordre « naturel » (`a2` avant `a10`) ; les valeurs NULL sont toujours en dernier ; le tri est stable.
- **EXG-L11-05** — Un résultat **nouveau** (nouvelle exécution, nouvel aperçu ou nouveau calcul) remet filtres et tri à zéro ; « Lignes suivantes » de l'aperçu les conserve. Un bouton « Effacer filtres et tri » apparaît tant que l'un des deux est actif.
- **EXG-L11-06** — « Exporter en CSV » écrit les lignes **telles qu'affichées** : filtrées et triées.
- **EXG-L11-07** — Dans les statistiques, les filtres et tris portent sur le texte affiché de chaque cellule (le taux de NULL se filtre comme « 12,5 % »), et le tri sur la valeur numérique sous-jacente.
- **EXG-L11-08** — L'éditeur SQL accepte **plusieurs requêtes séparées par `;`** (hors chaînes, identifiants, `$$…$$` et commentaires). « Exécuter » (ou Ctrl+Entrée) lance : 1) le texte **sélectionné**, s'il y en a ; 2) sinon la **requête où se trouve le curseur** ; 3) sinon, si le curseur n'est dans aucune requête (espaces ou `;` après la dernière, entre deux `;`), la **première** ; un texte sans requête donne « La requête SQL est vide ».
- **EXG-L11-09** — Seule la requête lancée entre dans l'historique, est soumise à la confirmation d'une modification et sert aux statistiques. La carte du résultat rappelle le début de la requête lancée. Une sélection de plusieurs requêtes est refusée avec un message qui dit de n'en sélectionner qu'une.
- **EXG-L11-10** — « Charger un script SQL » place **tout le texte du fichier** dans l'éditeur et **n'ajoute rien à l'historique** ; rien n'est exécuté. La notification donne le nombre de requêtes du fichier. Un fichier vide ou sans aucun texte : message, l'éditeur est inchangé (remplace EXG-L9-06 et EXG-L9-07 pour le chargement ; le rappel depuis l'historique ne change pas).
- **EXG-L11-11** — Libellés et aide en français et en anglais : l'aide de l'éditeur explique le choix de la requête lancée, celle des tableaux le filtre et le tri.

## Contrat

Pas de route nouvelle. Fonctions pures dans `src/table/` (`filter.ts` : syntaxe et comparaison ; `state.ts` : état filtre et tri,
lignes visibles ; `models.ts` : modèles de tableau pour l'aperçu, le résultat SQL et les statistiques) et `src/sql/split.ts`
(`statementAt`). Seul changement serveur : le texte du message « une seule requête à la fois ».

## Critères d'acceptation

- **CA-L11-01** — Syntaxe : contient (casse ignorée), `=`, `!`, `>` `>=` `<` `<=` numériques et alphabétiques, `NULL`, `!NULL`, `a|b`, espaces de bordure ignorés, NULL exclu des filtres de texte.
- **CA-L11-02** — Plusieurs colonnes se combinent en ET ; un filtre vide ne change rien ; les indices renvoyés suivent l'ordre d'origine sans tri.
- **CA-L11-03** — Suggestions : valeurs distinctes de la colonne contenant le texte, plus fréquentes d'abord, 50 au plus, `NULL` proposé si présent, sans doublon.
- **CA-L11-04** — Tri : numérique (`2` avant `10`), naturel (`a2` avant `a10`), NULL en dernier dans les deux sens, stable, cycle croissant → décroissant → aucun.
- **CA-L11-05** — Modèles : aperçu et résultat SQL (cellules tronquées, booléens, nombres), statistiques (filtre sur le texte affiché, tri sur la valeur numérique).
- **CA-L11-06** — L'export CSV de l'aperçu, du résultat SQL et des statistiques ne contient que les lignes filtrées, dans l'ordre trié.
- **CA-L11-07** — `statementAt` : sélection vide, curseur dans la 1re, la 2e, juste après un `;`, dans des espaces avant une requête, après la dernière (donne la première) ; `;` dans une chaîne, un commentaire, `$$` ignorés ; texte sans requête.
- **CA-L11-08** — Chargement d'un fichier : tout le texte dans l'éditeur, historique inchangé (y compris le texte remplacé), notification avec le nombre de requêtes, fichier vide refusé.
- **CA-L11-09** — Galata : filtre par colonne dans l'aperçu (contient, `>`, `NULL`, deux colonnes), auto-complétion, « n sur N », effacement ; filtre conservé après « Lignes suivantes » et remis à zéro à la relance.
- **CA-L11-10** — Galata : tri par clic sur le nom (croissant, décroissant, aucun) dans l'aperçu, le résultat SQL et les statistiques ; l'export CSV suit le filtre et le tri.
- **CA-L11-11** — Galata : trois requêtes dans l'éditeur ; curseur dans la deuxième → la deuxième est lancée ; sélection → la sélection ; curseur après la dernière → la première ; l'historique ne reçoit que la requête lancée.
- **CA-L11-12** — Galata : « Charger un script SQL » met tout le fichier dans l'éditeur sans toucher à l'historique.
- **CA-L11-13** — Les libellés et l'aide du lot existent en français et en anglais ; le serveur traduit le nouveau message.

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L11-01 à 08, 13 | jest et pytest | non |
| CA-L11-09 à 12 | e2e Galata (vrai serveur Jupyter, API simulée) | non |

## Questions ouvertes liées

Aucune. À valider chez l'utilisateur : l'ergonomie des filtres sur une grosse échantillon (20 000 lignes) et le choix de ne rien
garder du brouillon quand un fichier est chargé (le rappel depuis l'historique, lui, conserve toujours le brouillon).

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
