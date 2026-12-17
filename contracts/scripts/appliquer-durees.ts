// Applique au contrat IsitAI déjà déployé les durées définies dans contracts/.env :
//   DUREE_VOTE_MINUTES, DUREE_VOTE_MAX_MINUTES, DELAI_REVELATION_MINUTES
//
// Lancé automatiquement après chaque déploiement, ou à la main après avoir modifié .env :
//   npm run durees:local     |     npm run durees:sepolia
//
// Seul le propriétaire du contrat (le compte qui l'a déployé) peut changer ces durées.
// Les défis déjà publiés gardent leurs dates ; les nouvelles durées valent pour les suivants.
import "dotenv/config";
import { readFileSync } from "node:fs";
import { network } from "hardhat";

function minutes(nom: string): bigint {
  const valeur = Number(process.env[nom]);
  if (!Number.isFinite(valeur) || valeur <= 0) {
    throw new Error(`${nom} manquant ou invalide dans contracts/.env (copiez .env.example en .env).`);
  }
  return BigInt(Math.round(valeur * 60)); // le contrat compte en secondes
}

const voteMin = minutes("DUREE_VOTE_MINUTES");
const voteMax = minutes("DUREE_VOTE_MAX_MINUTES");
const revelation = minutes("DELAI_REVELATION_MINUTES");
if (voteMin > voteMax) throw new Error("DUREE_VOTE_MINUTES doit être inférieur ou égal à DUREE_VOTE_MAX_MINUTES.");

const { viem } = await network.getOrCreate();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();
const adresses = JSON.parse(readFileSync(`ignition/deployments/chain-${chainId}/deployed_addresses.json`, "utf8"));
const jeu = await viem.getContractAt("IsitAI", adresses["IsitAIModule#IsitAI"]);

const actuel = await Promise.all([jeu.read.dureeMin(), jeu.read.dureeMax(), jeu.read.delaiRevelation()]);
const afficher = ([min, max, rev]: readonly bigint[]) =>
  `vote ${Number(min) / 60}–${Number(max) / 60} min, révélation ${Number(rev) / 60} min`;

if (actuel[0] === voteMin && actuel[1] === voteMax && actuel[2] === revelation) {
  console.log(`✅ Durées déjà à jour (${afficher(actuel)}).`);
} else {
  console.log(`Avant : ${afficher(actuel)}`);
  const hash = await jeu.write.definirDurees([voteMin, voteMax, revelation]);
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`✅ Après : ${afficher([voteMin, voteMax, revelation])}`);
}
