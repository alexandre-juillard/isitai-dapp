// Ajoute (ou met à jour) un jeton accepté par IsitAI : par exemple le coin d'un camarade.
//
// Usage (PowerShell), depuis le dossier contracts :
//   $env:JETON="0xAdresseDuCoin"; $env:MISE_MIN="1"; $env:MISE_MAX="50"; $env:CAUTION="5"
//   npx hardhat run scripts/ajouter-jeton.ts --network sepolia
//
// Les montants sont en unités "humaines" (5 = 5 jetons), le script lit les décimales du jeton.
// ⚠️ Lisez le code du jeton avant de l'autoriser : un jeton piégé pourrait bloquer des parties.
import { readFileSync } from "node:fs";
import { network } from "hardhat";
import { getAddress, parseUnits } from "viem";

const { viem } = await network.getOrCreate();
const publicClient = await viem.getPublicClient();
const chainId = await publicClient.getChainId();

const deploiement = JSON.parse(
  readFileSync(`ignition/deployments/chain-${chainId}/deployed_addresses.json`, "utf8"),
);
const jeu = await viem.getContractAt("IsitAI", deploiement["IsitAIModule#IsitAI"]);

const adresseJeton = getAddress(process.env.JETON ?? "");
const jeton = await viem.getContractAt("JetonIAI", adresseJeton); // n'importe quel ERC-20 suffit pour lire
const [symbole, decimales] = await Promise.all([jeton.read.symbol(), jeton.read.decimals()]);

const montant = (nom: string) => parseUnits(process.env[nom] ?? "", decimales);
const [miseMin, miseMax, caution] = [montant("MISE_MIN"), montant("MISE_MAX"), montant("CAUTION")];

console.log(`Autorisation de ${symbole} (${decimales} décimales) sur la chaîne ${chainId}…`);
const hash = await jeu.write.configurerJeton([adresseJeton, miseMin, miseMax, caution]);
await publicClient.waitForTransactionReceipt({ hash });
console.log(`✅ ${symbole} accepté : mises de ${process.env.MISE_MIN} à ${process.env.MISE_MAX}, caution ${process.env.CAUTION}.`);
