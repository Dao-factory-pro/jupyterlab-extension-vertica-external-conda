# Audit UX de l'extension et propositions de changement

> **Archive** : document terminé, gardé pour mémoire (ne reflète plus l'état du code). Point d'entrée : [synthèse](../synthese.md).

Contrôle réalisé en **1366×768** (thème clair, branche `feature/refonte-graphique`, API simulée) sur les parcours :
premier lancement, arbre, recherche, menu contextuel, « Générer un SELECT », aperçu (erreur, vide), statistiques, aide,
éditeur SQL (erreur, confirmation d'écriture, enregistrement, chargement). Méthode : évaluation heuristique (Nielsen),
lecture du code et de tests sur l'interface.

> **Statut** : l'ensemble des propositions a été accepté et **mis en œuvre** dans le lot 12 (`specs/lot-12-audit-ux.md`, décision D-60) ;
> les tableaux ci-dessous décrivent les constats d'origine.

Légende : **Gravité** 1 = bloque ou induit en erreur, 2 = gêne, 3 = confort. **Effort** S < ½ journée, M ≈ 1 jour, L > 1 jour.

## Ce qui fonctionne bien (à conserver)

- Les actions risquées sont protégées : la confirmation d'écriture met le bouton destructeur en rouge et **le focus sur
  « Annuler »** ; le calcul sur la table complète demande une confirmation.
- Les états de chargement, d'erreur, de vide et d'annulation existent partout, avec « Réessayer ».
- Le contenu des cellules `NULL` est distinct de la chaîne « NULL » ; les colonnes de statistiques ne reposent pas que sur la
  couleur (badges « clé potentielle », « entièrement nulle »).
- Libellés centralisés, français et anglais, aide contextuelle sur chaque écran, clavier (Ctrl+Entrée, flèches de l'arbre).

## A. Corrections (défauts constatés)

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **A1** | Dans « Générer un SELECT », chaque colonne cochable porte un « › » à droite : il suggère un sous-menu, or c'est une case à cocher. Effet de bord du lot 10, **présent dans la v0.2.0**. | 1 | Retirer l'indicateur des lignes de `columnItem` (garder les résultats de recherche et l'historique). | S |
| **A2** | Le message « Aucune connexion VerticaPy disponible. » cite un outil qui n'est plus utilisé (le format du fichier seul est conservé) et ne dit pas **où** est lu le fichier (l'état vide). | 1 | « Aucune connexion trouvée dans `~/.vertica/connections.verticapy` (ou `VERTICAPY_CONNECTION`) » + bouton « ? » ouvrant l'aide sur le format. | S |
| **A3** | Le test e2e du bouton « ? » échoue de temps en temps sous charge (dialogue pas encore fermé après 5 s). | 3 | Délai porté à 15 s (déjà fait sur la branche, `ui-tests/tests/help.spec.ts`). | S |

## B. Où va le fichier ? (écritures)

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **B1** | « Enregistrer sous » dit « répertoire courant du navigateur de fichiers » **sans dire lequel** : l'utilisateur ne sait pas où le fichier est écrit, ni comment le changer sans quitter l'onglet. | 1 | Afficher le chemin réel dans la boîte (`Dossier : projets/sql/`), et un lien « Changer de dossier… » (sélecteur de dossiers). Même chose après l'enregistrement : la notification propose « Ouvrir le dossier ». | M |
| **B2** | Le nom proposé `requete_20261127-19111…` est tronqué dans le champ et peu parlant. | 2 | Champ plus large ; nom daté lisible (`requete_2026-11-27_19h11.sql`) ; pour un export de table, nom de l'objet en premier (déjà le cas). | S |

## C. Recherche et navigation

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **C1** | Pendant une recherche, la **liste des résultats est une boîte minuscule au-dessus de l'arbre**, qui reste affiché dessous : deux listes en concurrence, résultats d'objets et de colonnes mélangés. | 1 | Pendant la saisie, les résultats **remplacent** l'arbre (groupes « Objets » puis « Colonnes », terme trouvé en gras, Échap = retour à l'arbre, flèches pour naviguer). | M |
| **C2** | Le menu contextuel (9 entrées) n'a ni séparateur ni indication de l'action par défaut ; « Insérer » et « Générer un SELECT » se ressemblent. | 2 | Regrouper (Copier / Générer et insérer / Explorer / Filtre) avec séparateurs ; « Insérer » → « Insérer le nom dans le bloc-notes » ; rappeler « double-clic » à côté d'« Aperçu ». | S |
| **C3** | Le bouton ⏻ de l'en-tête (« Reconnecter ») ressemble à « quitter ». | 2 | Remplacer par l'icône « actualiser la connexion » ou le placer dans un petit menu « ⋯ » avec « Actualiser » et « Reconnecter ». | S |
| **C4** | Premier lancement : seul « Sélectionnez une connexion. » est affiché, les icônes sont grisées sans explication. | 3 | Carte d'accueil : 3 lignes (choisir une connexion, double-clic = aperçu, clic droit = actions) + lien vers l'aide. | S |

## D. Fenêtres de dialogue

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **D1** | Dans « Générer un SELECT », **« Annuler » est le bouton le plus visible** (plein, focalisé) alors que « Insérer » et « Copier » sont petits, bordés et au-dessus, sur deux lignes. Hiérarchie inversée. | 1 | Pied de dialogue sur une ligne : « Annuler » discret à gauche, « Copier » secondaire, **« Insérer » principal** (accent) à droite ; le focus initial reste sur la première colonne ou « Insérer ». | M |
| **D2** | Les dialogues « Confirmer la modification » sont corrects mais la requête affichée est tronquée sur une ligne. | 3 | Zone de requête sur plusieurs lignes (hauteur max, défilement) et rappel de la connexion cible en gras. | S |

## E. Tableaux de résultats

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **E1** | **Aucune copie** : pas de copie d'une cellule, d'une ligne ou d'une colonne (seulement l'export CSV complet). Pour un outil d'exploration, c'est le premier réflexe attendu. | 1 | Sélection de cellule(s) au clic / Maj+clic, Ctrl+C (valeur ou lignes en TSV, collable dans un tableur), entrées « Copier la cellule / la ligne / la colonne » au clic droit. | M |
| **E2** | La barre de filtre occupe 3 lignes (nom / type / zone de filtre) en permanence, même quand on ne filtre pas. | 2 | Ligne de filtres **repliée par défaut** : bouton « Filtrer » (icône entonnoir) dans la barre du tableau ; elle s'ouvre seule dès qu'un filtre est actif. Gain : ≈ 30 px par tableau. | M |
| **E3** | Largeur de colonne fixe (160 px) : les valeurs longues sont coupées, sans moyen d'élargir. | 2 | Poignée de redimensionnement dans l'en-tête, double-clic = ajuster au contenu ; largeurs mémorisées par onglet. | M |
| **E4** | Les chiffres alignés à droite sont bons, mais les dates et valeurs longues ne se distinguent pas du texte. | 3 | Police à chasse fixe optionnelle pour les identifiants et horodatages ; infobulle déjà présente. | S |

## F. Éditeur SQL

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **F1** | Une erreur de requête s'affiche en bloc rose sans **position** ni détail ; le serveur renvoie pourtant un code et un détail. | 1 | Souligner la zone fautive quand la position est connue, afficher le code court, un lien « Détails » (repliable) et un bouton « Copier l'erreur ». Idem pour l'aperçu et les statistiques (bouton « Réessayer » pleine largeur sans détail). | M |
| **F2** | Pendant l'exécution : « Exécution en cours… » sans durée ; impossible de savoir si une requête de 2 minutes est vivante. | 2 | Compteur de temps écoulé (mm:ss) à côté de « Annuler », annonce `aria-live` discrète toutes les 10 s. | S |
| **F3** | Avec plusieurs requêtes dans l'éditeur, rien n'indique **laquelle** sera lancée. | 2 | Surligner discrètement la requête active (sous le curseur) dans la marge ; la carte du résultat rappelle déjà la requête lancée. | M |
| **F4** | « Lignes » ne dit pas que c'est un plafond d'affichage. | 3 | « Lignes max. » avec infobulle ; avertissement quand le résultat est tronqué (déjà signalé par une pastille). | S |

## G. Libellés et cohérence

| # | Constat | Gravité | Proposition | Effort |
|---|---|---|---|---|
| **G1** | Verbes disparates : « Exporter en CSV », « Sauvegarder en SQL », « Charger un script SQL ». | 3 | Si vous le souhaitez : « Exporter en CSV », « Enregistrer le script (.sql) », « Ouvrir un script (.sql) » (libellés demandés au lot 10 : à ne changer que sur votre accord). | S |
| **G2** | « Échantillon : premières lignes (LIMIT) » (statistiques) : jargon SQL ; le risque de biais de l'échantillon (premières lignes ≠ lignes représentatives) n'est expliqué que dans le bandeau. | 3 | « Échantillon : les 10 000 premières lignes » + icône d'aide « biais possible » ouvrant une explication d'une phrase. | S |

## H. Accessibilité et robustesse (à vérifier avec vous)

- Contraste : le texte secondaire (11 px, gris) passe en clair ; **à mesurer** sur votre thème et en sombre (outil d'audit
  de contraste sur les 8 combinaisons de la refonte).
- Navigation clavier : arbre, boutons, filtres de colonnes et dialogues sont atteignables ; **le tableau lui-même n'a pas de
  navigation au clavier** (flèches entre cellules) : à traiter avec E1.
- Lecteurs d'écran : tri (`aria-sort`), filtres (`aria-label`) et états (`role="status"`) sont annoncés ; la liste de
  suggestions des filtres repose sur le `<datalist>` du navigateur (rendu variable selon navigateur).
- Largeur du panneau latéral à 220 px (minimum) : non couvert par les tests visuels actuels.

## Ordre conseillé

1. **Immédiat (publiable en 0.2.1)** : A1, A2, A3.
2. **Lot « clarté des écritures et dialogues »** : B1, B2, D1, D2, C3.
3. **Lot « exploration des résultats »** : E1, E2, E3, F1, F2.
4. **Lot « recherche »** : C1, C2, C4.
5. Le reste selon vos retours d'utilisation réelle.

## Décisions attendues

Indiquez pour chaque lot (ou chaque numéro) : **oui / non / plus tard**, et si vous voulez des tests visuels « après » de
chaque lot avant de fusionner. Les propositions touchant à des libellés (G1) ou au comportement du double-clic ne seront
faites qu'avec votre accord explicite.

