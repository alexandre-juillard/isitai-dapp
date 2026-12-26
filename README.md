# 🤖 IsitAI : « IA ou pas IA ? »

Une DApp où l'on publie des images et où les joueurs **misent** pour deviner si elles ont été
générées par une IA. Les mises se font dans des **jetons ERC-20 sans valeur** : l'IAI (jeton du jeu,
gratuit via un robinet) ou les coins créés par les camarades de classe.

## Architecture

```
 Navigateur (frontend/)                     Serveur de modération (serveur/)
 React + Reown + wagmi        image ──►     1. nettoie l'image (supprime EXIF/C2PA)
                                            2. la fait analyser par Claude
                              ◄── CID +     3. la publie sur IPFS (Pinata)
                                 certificat 4. signe un certificat EIP-712
        │
        │ transactions (MetaMask)
        ▼
 Blockchain (contracts/) ─ Sepolia via QuickNode, ou nœud Hardhat local
   JetonIAI.sol : ERC-20 + robinet (100 IAI / 24 h)
   IsitAI.sol   : défis, votes, révélation, gains ; n'accepte que les images certifiées
```

## Déroulement d'un défi

1. **Publier.** L'auteur choisit une image, la vraie réponse et un jeton. Le serveur modère l'image.
   La réponse est cachée : seule son **empreinte** `keccak256(réponse, sel aléatoire)` part sur la blockchain.
   L'auteur dépose une **caution**.
2. **Voter.** Avant la fin du compte à rebours, chaque joueur mise sur 🤖 IA ou 🧑 Humain.
   L'auteur peut **prolonger** le compte à rebours, jamais le raccourcir.
3. **Révéler.** Après les votes, l'auteur a un délai (2 min par défaut, réglable dans `contracts/.env`) pour révéler sa réponse (son navigateur a gardé le sel).
   Il récupère sa caution plus **5 %** des mises perdantes.
4. **Réclamer.** Les gagnants récupèrent leur mise plus leur part des mises perdantes
   (moins **3 %** de commission et le bonus de l'auteur).

Cas particuliers gérés par le contrat :

| Situation | Résultat |
|---|---|
| Personne n'a trouvé | Tout le monde est remboursé |
| L'auteur ne révèle jamais | Les joueurs sont remboursés **et** se partagent sa caution |
| Un modérateur annule le défi | Les joueurs sont remboursés, la caution est confisquée |
| Défi expiré sans aucun vote | « Clore ce défi » envoie la caution à la trésorerie |

## Notions de Solidity à étudier dans le code

| Notion | Où |
|---|---|
| ERC-20, `approve` / `transferFrom` | `JetonIAI.sol`, `IsitAI._recevoir` |
| Commit-reveal (réponse cachée) | `publier` / `reveler` |
| Signatures EIP-712 vérifiées on-chain | `_verifierCertificat` + `serveur/src/certificat.ts` |
| Paiements « pull » (chacun réclame) | `reclamer`, `montantReclamable` |
| Protection contre la réentrance | `nonReentrant` (OpenZeppelin) |
| Jetons non standard (SafeERC20, frais cachés) | `_recevoir`, test « jeton à frais » |
| Rôles : propriétaire, modérateurs | `Ownable`, `estModerateur` |
| Gestion du temps (`block.timestamp`) | `finVotes`, `finRevelation`, tests avec `time.increase` |

---

## Lancer IsitAI en local (4 terminaux)

Prérequis : avoir fait le livre d'or (MetaMask, réseau Hardhat dans MetaMask, Project ID Reown).

**Terminal 1 : blockchain locale**
```powershell
cd contracts
npm install
npm test
npm run node
```

**Terminal 2 : déploiement** (IAI, IsitAI et un faux coin de camarade « CamaCoin »)
```powershell
cd contracts
copy .env.example .env
npm run deploy:local
```
Après chaque déploiement, deux étapes s'enchaînent automatiquement : les durées de `contracts/.env`
sont appliquées au contrat (voir ci-dessous), puis les nouvelles adresses sont copiées dans le frontend.
Le site prend les nouvelles adresses sans redémarrage.

### Régler les durées du jeu (`contracts/.env`)

| Variable | Rôle | Valeur par défaut |
|---|---|---|
| `DUREE_VOTE_MINUTES` | durée de vote minimale, proposée par défaut à la publication | 5 |
| `DUREE_VOTE_MAX_MINUTES` | durée de vote maximale (prolongations comprises) | 10080 (7 jours) |
| `DELAI_REVELATION_MINUTES` | temps laissé à l'auteur pour révéler, après la fin des votes | 2 |

Après une modification, appliquez les valeurs sans redéployer :
```powershell
npm run durees:local
```
Pour Sepolia, c'est `npm run durees:sepolia`. Ces commandes doivent être lancées depuis le compte
propriétaire du contrat. Les défis déjà publiés gardent leurs dates ; les nouvelles valeurs
s'appliquent aux défis suivants.

**Terminal 3 : serveur de modération**
```powershell
cd serveur
npm install
copy .env.example .env
npm start
```
Par défaut, `.env` désactive la modération (`MODERATION=desactivee`, autorisé **seulement** en local)
et stocke les images sur le disque. Aucun compte n'est nécessaire pour commencer.

Pour vérifier que tout s'enchaîne sans navigateur, ce script joue une partie complète :
```powershell
npm run parcours
```

**Terminal 4 : frontend**
```powershell
cd frontend
npm install
copy .env.example .env.local
```
Mettez votre `VITE_REOWN_PROJECT_ID` dans `.env.local`, puis :
```powershell
npm run dev
```
Ouvrez http://localhost:5174.

**Dans MetaMask**, importez **deux ou trois comptes de test** du nœud Hardhat
(clés affichées dans le terminal 1, publiques : jamais de vrais fonds dessus).
Passez de l'un à l'autre pour jouer l'auteur puis les joueurs :
robinet, publication, votes, révélation, gains.

> Pour tester la révélation sans attendre la fin du compte à rebours, avancez le temps de la blockchain locale
> (ici de 2 heures) :
> ```powershell
> Invoke-RestMethod -Uri http://127.0.0.1:8545 -Method Post -ContentType "application/json" -Body '{"jsonrpc":"2.0","id":1,"method":"evm_increaseTime","params":[7200]}'
> ```
> ```powershell
> Invoke-RestMethod -Uri http://127.0.0.1:8545 -Method Post -ContentType "application/json" -Body '{"jsonrpc":"2.0","id":2,"method":"evm_mine","params":[]}'
> ```
> L'interface suit l'heure de la blockchain, pas celle de votre ordinateur.

---

## Activer la vraie modération (Claude)

1. Connectez le serveur à l'API Claude : le plus simple est `ant auth login` (compte Claude Console,
   connexion dans le navigateur). Sinon, créez une clé API dans la Console et mettez-la dans
   `ANTHROPIC_API_KEY` du fichier `.env`.
2. Dans `serveur/.env`, passez `MODERATION=claude` et relancez `npm start`.

Chaque image est analysée par le modèle `claude-opus-5-5` (effort `low`). Le coût est de l'ordre du
centime par image. La politique de modération est dans `serveur/src/moderation.ts` : adaptez-la.
Une image refusée n'est **jamais** stockée ni publiée.

## Activer IPFS (Pinata)

Mettez votre JWT Pinata dans `PINATA_JWT` (fichier `serveur/.env`). Les images partent alors sur IPFS
et le contrat stocke leur CID. Côté frontend, `VITE_IPFS_GATEWAY` choisit la passerelle d'affichage.

---

## Déployer sur Sepolia (QuickNode)

1. **Clé du serveur de modération** : dans `serveur/`, lancez `npm run nouvelle-cle`.
   Mettez la clé privée dans `serveur/.env` (`MODERATEUR_CLE_PRIVEE`), et passez `MODERATION=claude`.
2. **Paramètres** : copiez `contracts/ignition/parametres/sepolia.exemple.json` en `sepolia.json`.
   Mettez dans `signataire` l'adresse affichée à l'étape 1, et dans `tresorerie` votre adresse MetaMask.
3. **Secrets** (si ce n'est pas déjà fait pour le livre d'or) :
   ```powershell
   npx hardhat keystore set SEPOLIA_RPC_URL
   ```
   ```powershell
   npx hardhat keystore set SEPOLIA_PRIVATE_KEY
   ```
4. **Déploiement**, depuis `contracts/` :
   ```powershell
   npm run deploy:sepolia
   ```
5. Relancez le serveur et le frontend (avec `VITE_SEPOLIA_RPC_URL` = votre endpoint QuickNode).

## Ajouter le coin d'un camarade

Le contrat n'accepte que les jetons de sa **liste blanche**. Avant d'en ajouter un, **lisez son code** :
un jeton qui prélève des frais ou modifie les soldes sera refusé automatiquement, mais un jeton
malveillant pourrait par exemple bloquer ses transferts et geler les parties en cours.

Depuis `contracts/`, avec le compte propriétaire, fixez les montants en unités du jeton :
```powershell
$env:JETON="0xAdresseDuCoin"; $env:MISE_MIN="1"; $env:MISE_MAX="50"; $env:CAUTION="5"
```
```powershell
npm run ajouter-jeton -- --network sepolia
```
Le script lit lui-même le nombre de décimales du jeton.

## Administration (propriétaire du contrat)

Fonctions disponibles dans `IsitAI.sol` :
- `definirDurees(min, max, delaiRevelation)` : bornes du compte à rebours (appliquées depuis `contracts/.env` par `npm run durees:local` ou `durees:sepolia`) ;
- `definirPrelevements(commission, bonusAuteur)` : en points de base (300 = 3 %), 20 % au total maximum ;
- `definirModerateur(adresse, true)` : donne le droit d'annuler un défi (section « Modération » de chaque défi dans l'interface) ;
- `retirerJeton(adresse)` : plus de nouveaux défis dans ce jeton, les défis en cours continuent.

## Limites connues (pistes d'amélioration pour le projet)

- **L'auteur connaît la réponse** : il pourrait voter avec un second compte. La mise maximale limite
  le gain possible. Pistes : réputation, liste de comptes vérifiés, plafond de gains par auteur.
- **Les votes sont publics** : on peut suivre la majorité. Piste : un second commit-reveal pour les votes.
- **La réponse secrète vit dans le navigateur de l'auteur** : boutons « Exporter mes réponses »
  pour la sauvegarder et « Restaurer une sauvegarde » pour la retrouver dans un autre navigateur.
- **Le serveur de modération est centralisé** : c'est un compromis assumé. La blockchain garantit
  le jeu, le serveur garantit le contenu.
