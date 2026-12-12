# Lot 12 — Audit UX : corrections et améliorations

- **Statut** : code livré ; à valider à l'écran
- **MVP** : non
- **Dépend de** : lots 3, 6, 7, 8, 9, 10 et 11
- **Règles transverses applicables** : RT-03, RT-12, RT-13, RT-15

## Objectif

Mettre en œuvre les 22 propositions de l'audit UX (contrôle réalisé en 1366×768 ; le document d'origine n'est plus dans le dépôt) : corriger les défauts constatés,
dire où les fichiers sont écrits, clarifier la recherche et les dialogues, rendre les tableaux copiables et ajustables,
détailler les erreurs SQL.

## Exigences

- **EXG-L12-01** (A1) — Les lignes à cocher de « Générer un SELECT » n'ont pas d'indicateur « › » (réservé aux listes qui s'ouvrent : résultats de recherche, historique).
- **EXG-L12-02** (A2) — Sans connexion, le message dit où le fichier est lu (`~/.vertica/connections.verticapy` ou `VERTICAPY_CONNECTION`) et renvoie à l'aide ; il ne cite plus VerticaPy comme outil.
- **EXG-L12-03** (B1) — « Enregistrer sous » affiche le **dossier cible** réel, avec « Changer de dossier… » (sélecteur de dossiers : la boîte se ferme, le sélecteur s'ouvre **une seule fois**, même après plusieurs clics, puis la boîte revient avec le nom saisi et le dossier choisi ; D-103) ; la notification d'écriture propose « Ouvrir le dossier ».
- **EXG-L12-04** (B2) — Nom proposé lisible et triable : `<base>_AAAA-MM-JJ_HH-MM-SS.<ext>` ; champ assez large pour le montrer en entier.
- **EXG-L12-05** (C1) — Recherche : résultats groupés « Objets (n) » / « Colonnes (n) » avec le nombre total, terme trouvé en gras, liste défilante, flèches pour naviguer depuis la zone de saisie, Échap efface ; l'arbre filtré porte le libellé « Dans les schémas déjà chargés ».
- **EXG-L12-06** (C2) — Menu contextuel groupé par séparateurs (copier | générer et insérer | explorer | filtre) ; « Insérer » devient « Insérer le nom ».
- **EXG-L12-07** (C3) — L'icône ⏻ est remplacée par un menu « ⋯ » (« Actualiser », « Reconnecter »).
- **EXG-L12-08** (C4) — Avant le choix d'une connexion, une carte d'accueil donne trois repères (double-clic, clic droit, bouton « ? »).
- **EXG-L12-09** (D1) — Pied de « Générer un SELECT » sur une ligne : « Annuler » discret, « Copier » secondaire, « Insérer » principal (couleur d'accent).
- **EXG-L12-10** (D2) — La confirmation d'une modification nomme la connexion cible en gras et affiche la requête sur plusieurs lignes (défilement au-delà de 220 px).
- **EXG-L12-11** (E1) — Tableaux : sélection de cellules (clic, Maj+clic, glisser, flèches, Ctrl+A), **Ctrl+C** copie le rectangle en TSV (NULL vide), menu contextuel « Copier la cellule / la ligne / la colonne / la sélection » ; la copie suit filtre et tri.
- **EXG-L12-12** (E2) — La ligne de filtres des colonnes est **repliée par défaut** ; un bouton « Filtres » l'affiche ; elle reste affichée tant qu'un filtre est actif.
- **EXG-L12-13** (E3) — Largeur de colonne ajustable (poignée à glisser, double-clic = ajuster au contenu, bornes 60 à 800 px), remise à zéro avec un nouveau résultat.
- **EXG-L12-14** (E4) — Les colonnes de dates, heures et UUID s'affichent en police à chasse fixe.
- **EXG-L12-15** (F1) — Erreurs (aperçu, statistiques, SQL, panneau) : code, détails techniques repliables, « Réessayer » compact (pas de bouton de copie, D-75) ; pour une erreur SQL dont Vertica donne la **position**, la zone fautive est soulignée dans l'éditeur jusqu'à la prochaine modification.
- **EXG-L12-16** (F2) — Pendant une exécution, un compteur `mm:ss` est affiché à côté de « En cours ».
- **EXG-L12-17** (F3) — Quand l'éditeur contient plusieurs requêtes, celle qui sera lancée est repérée par un liseré dans la marge.
- **EXG-L12-18** (F4) — « Lignes » devient « Lignes max. » avec une infobulle (plafond de lecture et d'affichage).
- **EXG-L12-19** (G1) — Boutons de fichiers : « Exporter en CSV », « Enregistrer le script (.sql) », « Ouvrir un script (.sql) » (« Export to CSV », « Save script (.sql) », « Open script (.sql) » en anglais).
- **EXG-L12-20** (G2) — Statistiques : « Échantillon : les premières lignes de la table » et une info-bulle ⓘ sur le biais possible d'un tel échantillon.
- **EXG-L12-21** (H) — Contrastes de texte ≥ 4,5:1 (mesurés en clair et en sombre sur 10 éléments) ; pas de débordement du panneau à sa largeur minimale ; les métriques de statistiques sans valeur ne sont pas affichées.

## Critères d'acceptation

- **CA-L12-01** — Copie : cellule, ligne, colonne, rectangle (TSV, NULL vide, tabulations et retours remplacés) dans l'ordre affiché (jest).
- **CA-L12-02** — Largeurs bornées et mémorisées, remises à zéro par un nouveau résultat ; redimensionner ou sélectionner ne recalcule pas les lignes visibles ; ligne de filtres repliée, imposée par un filtre ; ajustement au contenu ; colonne sous un décalage (jest).
- **CA-L12-03** — Position d'erreur lue dans le message ou le détail ; fin du mot fautif ; bornes de la requête sous le curseur (jest).
- **CA-L12-04** — Galata : accueil, menu « ⋯ ».
- **CA-L12-05** — Galata : séparateurs du menu contextuel, boîte SELECT (pas de « › », pied Annuler / Copier / Insérer principal).
- **CA-L12-06** — Galata : recherche groupée, terme en gras, navigation clavier, Échap.
- **CA-L12-07** — Galata : copie d'une cellule, d'un rectangle (Maj+flèches), d'une ligne, d'une colonne.
- **CA-L12-08** — Galata : redimensionnement (glisser, double-clic) et ligne de filtres repliable.
- **CA-L12-09** — Galata : erreur détaillée (code, détails, copie), zone fautive soulignée puis effacée, compteur de temps.
- **CA-L12-10** — Galata : requête active repérée seulement s'il y en a plusieurs.
- **CA-L12-11** — Galata : dossier cible affiché, « Changer de dossier… », nom lisible, « Ouvrir le dossier ».
- **CA-L12-13** — Galata : plusieurs clics sur « Changer de dossier… » n'ouvrent qu'un sélecteur ; il apparaît tout de suite, et la boîte « Enregistrer sous » revient après lui (D-103).
- **CA-L12-12** — Libellés français et anglais, nom de fichier horodaté lisible, statistiques sans colonnes vides (jest, voir CA-L11-14).

## Tests attendus

| CA | Niveau | Vertica réel |
|---|---|---|
| CA-L12-01 à 03, 12 | jest | non |
| CA-L12-04 à 11 | e2e Galata (vrai serveur Jupyter, API simulée) | non |

## Questions ouvertes liées

Aucune. À valider chez l'utilisateur : l'ergonomie de la sélection de cellules sur 20 000 lignes, la position du soulignement d'erreur (selon les messages réels de Vertica) et la pertinence du repliement des filtres.

## Définition de terminé

Voir `AGENTS.md`, section « Livrable d'un lot ».
