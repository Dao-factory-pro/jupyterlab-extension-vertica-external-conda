# Lot 29 — Plafonds annoncés, réglages simplifiés, langue

- **Statut** : livré ; à valider (B62)
- **MVP** : non
- **Dépend de** : lot 6 (aperçu), lot 8 (éditeur SQL), lot 9 (export CSV)
- **Origine** : passe de revue de l'utilisateur (points 12, 19, 21, 22, 23, 24). Décision D-124.

## Exigences

- **EXG-L29-01** — `GET /health` renvoie aussi `limits` (`previewMaxRows`, `sqlMaxRows`, `statsMaxSampleRows`) : les plafonds appliqués par le
  serveur (variables `VEXP_*`). Le navigateur retient le **plus bas** du plafond du serveur et de celui des réglages, et l'interface affiche cette valeur réelle.
- **EXG-L29-02** — Valeurs par défaut : plafonds du serveur et des réglages à **100 000** lignes pour l'aperçu et l'éditeur SQL ; échantillon
  des statistiques inchangé (10 000 000) ; lignes affichées par défaut : **1 000** pour l'aperçu et pour l'éditeur SQL.
- **EXG-L29-03** — Les descriptions des réglages de plafond disent que le serveur applique le sien et donnent les valeurs par défaut.
- **EXG-L29-04** — Le fichier CSV est toujours en UTF-8 **sans BOM** : réglage `csvBom`, case de la boîte et option de `buildCsv` supprimés.
- **EXG-L29-05** — Le réglage `selectInsertTemplate` est supprimé : le SELECT généré est inséré tel quel (la magic SQL a son entrée de menu, lot 28).
- **EXG-L29-06** — Le menu « ⋯ » du panneau propose un sous-menu **« Langue »** (Auto, Français, English ; D-133), qui écrit le réglage utilisateur `language` ; il reste
  ouvrable sans connexion (ses entrées de connexion sont alors grisées).

## Critères d'acceptation

- **CA-L29-01** — `/health` annonce les plafonds ; `capped` retient le plus bas (EXG-L29-01).
- **CA-L29-02** — Valeurs par défaut du serveur et du schéma des réglages (EXG-L29-02, 03).
- **CA-L29-03** — `buildCsv` ne produit jamais de BOM et le schéma n'a plus `csvBom` ni `selectInsertTemplate` (EXG-L29-04, 05).
- **CA-L29-04** — Le menu « ⋯ » contient un sous-menu « Langue » avec les trois choix et marque le choix courant (EXG-L29-06).
