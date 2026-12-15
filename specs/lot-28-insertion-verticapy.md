# Lot 28 — Insertion de code VerticaPy dans un notebook

- **Statut** : livré ; à valider (B61)
- **MVP** : non
- **Dépend de** : lot 4 (insertion), lot 5 (SELECT généré)
- **Origine** : passe de revue de l'utilisateur (points 9 et 10). Décision D-123. VerticaPy n'est **pas** une dépendance : l'extension écrit seulement du code que le notebook de l'utilisateur exécutera.

## Exigences

- **EXG-L28-01** — Menu contextuel d'une table ou d'une vue : **« Insérer comme code VerticaPy »** et **« Insérer en magic SQL »**, actifs seulement avec un
  notebook comme fenêtre active ; sinon un avertissement le dit.
- **EXG-L28-02** — Le code est inséré sous la cellule active, en **deux cellules** : une cellule de préparation, puis la cellule de travail.
  Préparation : `import verticapy as vp`, `vp.connect("<connexion active>")` et, pour la magic, `%load_ext verticapy.sql`. Travail :
  `vdf = vp.vDataFrame("schéma.table")` suivi de `vdf`, ou `%%sql` suivi de `SELECT * FROM schéma.table LIMIT <limite par défaut>;`
  (`%%sql` doit rester la première ligne de sa cellule, d'où deux cellules).
- **EXG-L28-03** — Seules les cellules de code **au-dessus** de l'insertion (cellule active comprise) sont lues : un `import verticapy`
  (avec son alias), un `%load_ext verticapy.sql` ou un `connect("<même connexion>")` déjà présents ne sont **pas** réinsérés ; une connexion
  différente (ou le dernier `connect` d'un autre nom) ajoute un `connect`. Si rien ne manque, aucune cellule de préparation.

## Critères d'acceptation

- **CA-L28-01** — Sans rien au-dessus : import, connexion (et `%load_ext` pour la magic) en préparation, puis le corps (EXG-L28-02).
- **CA-L28-02** — Avec import, `%load_ext` et la même connexion au-dessus : une seule cellule, le corps (EXG-L28-03).
- **CA-L28-03** — Alias d'import respecté (`import verticapy as v` → `v.vDataFrame`), connexion différente → nouveau `connect` seul.
- **CA-L28-04** — Hors notebook (pas de `codeAbove`), rien n'est inséré et un avertissement est donné ; dans un notebook, les cellules sont insérées dans l'ordre.
