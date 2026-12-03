# Proposition de refonte graphique

> **Archive** : document terminé, gardé pour mémoire (ne reflète plus l'état du code). Point d'entrée : [synthèse](../synthese.md).

Fusionnée dans `main` pour la 0.3.0 (branche `feature/refonte-graphique`). Tout tient dans **une couche de styles**
(`style/refonte.css`, chargée après `style/base.css`) et une classe de ligne ajoutée aux cellules de l'aperçu.
Retirer `refonte.css` de `style/index.css` et `style/index.js` rétablit l'apparence précédente. Aucun
comportement ni libellé ne change.

## Constats sur l'interface actuelle

- **Trop haute** : boutons de 32 px (style `jp-mod-styled` de JupyterLab), trois étages de barres avant le tableau.
- **Contraste dans le thème sombre** : bandeau « Statistiques estimées », légende, cellules à valeurs nulles et erreurs
  utilisent les teintes *pastel* du thème (`--jp-*-color3`), claires dans les deux thèmes, avec un texte clair : illisible
  en sombre (voir « avant »).
- **Chevauchement** (introduit par les filtres du lot 11) : la première ligne des statistiques passait sous l'en-tête collant.
- **Hiérarchie plate** : tous les boutons se ressemblent, sauf « Exécuter ».
- Tableaux sans repère de lecture (pas d'alternance de lignes), filtres de colonne très présents.

## Principes

1. **Densité** : contrôles de 24 px, marges réduites ; la barre SQL tient sur une ligne.
2. **Hiérarchie à trois niveaux** : principal (« Exécuter », accent plein et légère ombre), secondaire (bouton bordé, survol
   teinté), discret (icônes de l'en-tête et « ? » : sans bordure au repos).
3. **Teintes translucides** de la couleur d'accent et des couleurs d'état (`color-mix` sur les variables du thème) à la place
   des pastels : lisibles en clair comme en sombre, sans aucune couleur en dur.
4. **Tableaux** : en-tête collant sur fond neutre, alternance de lignes très légère, chiffres tabulaires, filtres de colonne
   discrets au repos (bordure au survol, accent au focus), barre « n sur N lignes » teintée.
5. **Cartes** (historique SQL, fiche de l'objet) : coins arrondis, bordures fines, pastilles teintées.

## Débordement des statistiques en 1366×768 (traité)

Les métriques **sans aucune valeur** dans le résultat (par exemple `trues` / `falses` sans colonne booléenne) ne sont plus
affichées (`usedMetricIndexes`) ; l'export CSV les garde toutes. Marges des cellules resserrées et colonne « Colonne » figée au
défilement horizontal : le tableau tient en entier à 1366 px de large. Voir aussi `docs/archives/audit-ux.md` (propositions de changement).

## Ce qui n'est pas dans la proposition (à discuter)

- Réorganiser les barres du panneau (par exemple regrouper « Connexion » et « Filtrer sur » sur une ligne) : cela demande de
  changer le balisage, pas seulement les styles.
- Remplacer les libellés des boutons par des icônes : plus léger mais moins explicite (contraire à la demande du lot 10).
- Polices et icônes : non touchées, elles suivent le thème JupyterLab.

## À valider

Le rendu sur votre écran et vos thèmes ; les tests visuels viennent d'un navigateur sans Vertica réel (API simulée).
