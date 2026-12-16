# Lot 33 — Panneau : filtres harmonisés, schéma courant, statut court

- **Statut** : livré ; à valider (B66)
- **MVP** : non
- **Dépend de** : lot 3 (arbre, filtres), lot 19 (état du catalogue), lot 22 (ticket Kerberos)
- **Origine** : retour de l'utilisateur (propositions validées : option B pour le statut). Décisions D-135 et D-136.

## Exigences

- **EXG-L33-01** — La **pastille Kerberos** est à droite du sélecteur de connexion (vert : sain, durée restante au survol ; orange ou rouge : voir le message) ; sous la connexion il ne reste que le message avec « Se connecter » quand le ticket est absent, expiré ou proche de l'expiration.
- **EXG-L33-02** — Les deux listes de filtre ont la **même présentation** : libellé à gauche, liste à droite, même largeur. « **Filtrer sur** » choisit les schémas, « **Chercher** » choisit le type (Tout, Table, Vue, Schéma, Colonne).
- **EXG-L33-03** — Nouveau périmètre « **Schéma courant (nom)** » dans « Filtrer sur » : le schéma du nœud sélectionné (le dernier schéma retenu si la sélection est effacée). Il **suit** la sélection tant qu'il est choisi, limite l'arbre et la recherche serveur à ce schéma, et n'ajoute pas de section « Épinglés ». Grisé tant qu'aucun schéma n'a été sélectionné.
- **EXG-L33-04** — La ligne d'état du catalogue est **courte** : « Catalogue » + une icône d'état (✓ à jour, ◐ schémas, tables et vues chargés, colonnes en arrière-plan, ⟳ chargement, ○ non chargé, ⚠ erreur) + l'heure de chargement (HH:MM) quand elle est connue. La phrase complète est au survol et dans `aria-label` ; un clic ouvre l'état détaillé du catalogue.

## Critères d'acceptation

- **CA-L33-01** — La pastille est dans la ligne de la connexion, avant la ligne du catalogue (EXG-L33-01).
- **CA-L33-02** — Le périmètre « schéma courant » : refusé sans sélection, suit la sélection, pas de section d'épingles, conserve le dernier schéma (EXG-L33-03).
- **CA-L33-03** — Les deux listes de filtre partagent la même présentation, « Chercher » a son libellé (EXG-L33-02).
- **CA-L33-04** — La ligne du catalogue est courte, avec les quatre icônes et le texte complet en `aria-label` (EXG-L33-04).

## Définition de terminé

`make check` vert ; B66 à valider à l'écran (présentation, pastille, schéma courant avec recherche serveur, statut du catalogue pendant et après chargement).
