# Sécurité réseau : pas de flux vers Internet depuis l'extension

Retour : [synthèse](synthese.md) · règle [RT-20](02-regles-transverses.md).

L'extension ne doit contacter **aucune machine sur Internet**. Elle ne joint que les machines internes (serveur Vertica,
miroirs) et la boucle locale.

## Blocage à l'exécution (`jupyterlab_vertica_explorer/reseau.py`)

Au démarrage du serveur JupyterLab, l'extension installe un **hook d'audit Python** (PEP 578) qui refuse tout
`socket.connect` vers une adresse IP publique : l'appel lève `PermissionError` avant qu'un paquet ne parte.
Autorisées : la boucle locale, les adresses privées (RFC 1918, ULA), les liens locaux, les sockets Unix.

Limites, à connaître :
- seul le **processus du serveur JupyterLab** est couvert : les noyaux (kernels) et les autres processus du poste ne le sont pas ;
- le hook **ne peut pas être retiré** une fois installé dans le processus (c'est voulu) ;
- la **résolution DNS** n'est pas filtrée : un nom public peut être résolu, la connexion qui suit est bloquée ;
- le blocage touche aussi les appels sortants de JupyterLab lui-même dans ce processus (par exemple la vérification de mises à jour) ;
- si l'hôte Vertica avait une adresse publique, sa connexion serait bloquée : le message le signale.

## Côté navigateur (`src/network-guard.ts`, D-72)

Deux protections s'exécutent **dans le navigateur du client** :

1. **L'extension ne parle qu'à son serveur Jupyter.** Toute requête de l'extension passe par `requestAPI`, qui refuse (code
   `NETWORK_BLOCKED`, avant d'envoyer quoi que ce soit) une URL dont l'origine diffère de celle de la page.
2. **Surveillance de la page.** Un observateur passif (`PerformanceObserver`) signale, **une fois par hôte**, toute requête de données
   (`fetch`, XHR, `sendBeacon`) que la page envoie vers une autre origine, **quelle qu'en soit la source** (une autre extension, une
   sortie de notebook…) : avertissement dans JupyterLab et trace dans la console du navigateur. Les images et feuilles de style ne
   comptent pas.

Limites : la surveillance **signale mais ne bloque pas** ; elle ne voit pas les requêtes qui ne passent pas par le navigateur (le
serveur est couvert par `reseau.py`). Pour que le navigateur **bloque** toute connexion de la page vers l'extérieur, il faudrait une
politique de sécurité de contenu (`connect-src 'self'`) : non activée, car elle toucherait tout JupyterLab, notebooks et autres
extensions compris (Q-30).

## Contrôle du code livré (`tests/test_aucun_reseau.py`)

Le test (lancé par `pytest`) vérifie le code suivi par git du paquet, de `tools/` et de `src/` : URL externes littérales,
modules réseau importés, appels `fetch` globaux du navigateur, téléchargements. Les exceptions listées sont documentées dans le
test.

## Exception : outil de construction

Le build conda (`make package`, recette `conda-recipe/`) télécharge les dépendances depuis conda-forge et le frontend depuis npm : c'est un outil de construction exécuté hors du paquet livré, qui n'en fait pas partie. Aucun outil livré ne télécharge (D-C1).

## Ce qui reste hors du dépôt

Le blocage ci-dessus ne protège que le processus serveur. Pour couvrir tout le poste, il faut l'infrastructure : pare-feu ou
proxy de l'entreprise avec sortie refusée par défaut (sauf Vertica et les miroirs internes), et installation des paquets depuis
des miroirs internes.
