# Partager une démo depuis son PC

Le mode démo ouvre AstraViewer à quelques invités, depuis ton ordinateur, avec ton IA (Ollama).
Chaque invité reçoit un lien personnel, a sa propre bibliothèque et un nombre limité de prompts
par jour. C'est fait pour une démo de quelques jours, pas pour un service permanent : le PC doit
rester allumé, et tous les invités partagent ta carte graphique.

## Une seule fois : installer cloudflared

`cloudflared` crée un tunnel chiffré entre ton PC et une adresse publique en `https://….trycloudflare.com`.
Pas de compte, pas de port à ouvrir sur la box, et ton adresse IP n'est pas exposée.

```
winget install --id Cloudflare.cloudflared
```

(Ferme et rouvre le terminal ensuite, pour qu'il trouve la commande.)

## Lancer la démo

```
npm run demo
```

La commande compile l'interface, lance le serveur de démo sur http://localhost:5175 et ouvre le tunnel.
Elle affiche l'adresse publique :

```
Adresse publique : https://exemple-de-mots.trycloudflare.com
```

L'application normale (`npm run dev`, port 5173) reste utilisable à côté, avec ta bibliothèque à toi.
Les invités n'y ont jamais accès.

## Inviter quelqu'un

Dans un autre terminal, pendant que la démo tourne :

```
npm run demo:invite -- "Alice"
npm run demo:invite -- "Bob" --days 3 --prompts 30
```

Par défaut, une invitation dure 7 jours et donne 60 appels à l'IA par jour. Un prompt sur un objet
coûte un appel. Un prompt de vue coûte un appel, plus un par objet que l'IA crée. Un appel qui échoue
n'est pas compté.

La commande affiche le lien à envoyer. Il n'est affiché qu'une fois : seule son empreinte est gardée.
À la première ouverture, le lien devient un cookie de session. L'invité retrouve ensuite l'application
à l'adresse de la démo, avec ses créations.

## Suivre et retirer

```
npm run demo:list                     # invités, expiration, appels du jour
npm run demo:revoke -- g-1a2b3c4d     # coupe l'accès tout de suite
npm run demo:link -- g-1a2b3c4d       # nouveau lien pour le même invité (l'ancien ne marche plus)
```

Ces commandes agissent tout de suite : le serveur relit les invitations quand elles changent.

## Ce qu'il faut savoir

- **L'adresse change à chaque `npm run demo`** (tunnel rapide). Après un redémarrage, renvoie un lien
  aux invités avec `npm run demo:link -- <id>`. Ils gardent leur bibliothèque.
  Pour une adresse fixe, il faut un compte Cloudflare gratuit et un nom de domaine (« tunnel nommé ») :
  voir la documentation de Cloudflare Tunnel.
- **Un seul modèle** : les invités utilisent le modèle par défaut du serveur (`OLLAMA_MODEL` s'il est
  installé). Ils ne peuvent ni en choisir un plus lent ni en installer un.
- **Une demande à la fois** : les prompts passent à la file. Au-delà de 8 demandes en attente, l'invité
  est prié de réessayer un peu plus tard.
- **Limites par invité** : 200 objets enregistrés, 2 Mo par requête, prompts de 2000 caractères au plus.
- **Où sont les données** : invitations et compteurs dans `demo/`, bibliothèques des invités dans
  `library/users/<id>/`. Rien de tout ça n'est versionné. Pour effacer un invité, supprime son dossier.
- **Le rendu se fait chez l'invité** : sa carte graphique calcule les images. Ton PC ne fait que
  l'IA et le stockage.
- Arrêter la démo : Ctrl+C dans le terminal de `npm run demo` (le tunnel se ferme avec).
