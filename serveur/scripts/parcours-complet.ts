// Joue une partie complète en local, sans navigateur, pour vérifier que tout s'enchaîne :
// serveur de modération → publication → votes → révélation → gains.
//
// Prérequis : `npm run node` et `npm run deploy:local` (contracts/), puis `npm start` (serveur/).
// Lancement : npm run parcours
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  formatEther,
  http,
  keccak256,
  parseEther,
  toHex,
  type Abi,
  type Address,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hardhat } from "viem/chains";

const SERVEUR = "http://localhost:8787";
const contrats = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts");
const abi = (fichier: string, nom: string) =>
  JSON.parse(readFileSync(join(contrats, "artifacts", "contracts", fichier, `${nom}.json`), "utf8")).abi as Abi;
const adresses = JSON.parse(
  readFileSync(join(contrats, "ignition", "deployments", "chain-31337", "deployed_addresses.json"), "utf8"),
);
const JEU = adresses["IsitAIModule#IsitAI"] as Address;
const IAI = adresses["IsitAIModule#JetonIAI"] as Address;
const abiJeu = abi("IsitAI.sol", "IsitAI");
const abiJeton = abi("JetonIAI.sol", "JetonIAI");

// Comptes de test Hardhat n° 2, 3 et 4 (clés publiques, connues de tous)
const [alice, bob, carole] = [
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
].map((cle) => createWalletClient({ account: privateKeyToAccount(cle as `0x${string}`), chain: hardhat, transport: http() }));
const lecteur = createPublicClient({ chain: hardhat, transport: http() });

type Joueur = typeof alice;
async function ecrire(joueur: Joueur, address: Address, abiC: Abi, functionName: string, args: unknown[] = []) {
  const { request } = await lecteur.simulateContract({ account: joueur.account, address, abi: abiC, functionName, args });
  const hash = await joueur.writeContract(request);
  return lecteur.waitForTransactionReceipt({ hash });
}
const lire = (address: Address, abiC: Abi, functionName: string, args: unknown[] = []) =>
  lecteur.readContract({ address, abi: abiC, functionName, args }) as Promise<any>;
const verifier = (condition: boolean, message: string) => {
  if (!condition) throw new Error(`ÉCHEC : ${message}`);
  console.log(`  ✔ ${message}`);
};

console.log("1. Chacun passe au robinet (100 IAI)");
for (const j of [alice, bob, carole]) await ecrire(j, IAI, abiJeton, "robinet").catch(() => {});

console.log("2. Alice envoie une image (avec des métadonnées EXIF) au serveur de modération");
const image = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 90, g: 75, b: 220 } } })
  .jpeg()
  .withExif({ IFD0: { Software: "Midjourney v7", Artist: "secret" } })
  .toBuffer();
verifier((await sharp(image).metadata()).exif !== undefined, "l'image envoyée contient bien de l'EXIF");

const formulaire = new FormData();
formulaire.append("image", new Blob([new Uint8Array(image)], { type: "image/jpeg" }), "photo.jpg");
formulaire.append("auteur", alice.account.address);
formulaire.append("chainId", "31337");
const rep = await fetch(`${SERVEUR}/api/moderer`, { method: "POST", body: formulaire });
const certificat = (await rep.json()) as { imageCid: string; expiration: string; signature: `0x${string}`; erreur?: string };
verifier(rep.ok, `le serveur accepte l'image (${certificat.imageCid ?? certificat.erreur})`);

const stockee = Buffer.from(await (await fetch(`${SERVEUR}/api/images/${certificat.imageCid}`)).arrayBuffer());
const meta = await sharp(stockee).metadata();
verifier(meta.format === "webp" && meta.exif === undefined, "l'image publiée est en WebP, sans aucune métadonnée");

const faux = new FormData();
faux.append("image", new Blob(["ceci n'est pas une image"], { type: "image/png" }), "faux.png");
faux.append("auteur", alice.account.address);
faux.append("chainId", "31337");
verifier((await fetch(`${SERVEUR}/api/moderer`, { method: "POST", body: faux })).status === 400, "un faux fichier image est refusé");

console.log("3. Alice publie le défi (réponse cachée : IA), votes ouverts 5 minutes");
const sel = toHex(crypto.getRandomValues(new Uint8Array(32)));
const empreinte = keccak256(encodeAbiParameters([{ type: "uint8" }, { type: "bytes32" }], [1, sel]));
await ecrire(alice, IAI, abiJeton, "approve", [JEU, parseEther("5")]);
const id = (await lire(JEU, abiJeu, "nombreDefis")) as bigint;
await ecrire(alice, JEU, abiJeu, "publier", [IAI, certificat.imageCid, empreinte, 300n, BigInt(certificat.expiration), certificat.signature]);
verifier((await lire(JEU, abiJeu, "lireDefi", [id])).imageCid === certificat.imageCid, `défi #${id} publié avec le certificat du serveur`);

const rejeu = await ecrire(alice, JEU, abiJeu, "publier", [IAI, certificat.imageCid, empreinte, 300n, BigInt(certificat.expiration), certificat.signature]).catch((e) => e);
verifier(rejeu instanceof Error && rejeu.message.includes("ImageDejaUtilisee"), "réutiliser le même certificat est impossible");

console.log("4. Bob mise 10 IAI sur « IA », Carole 20 IAI sur « Humain »");
const soldeBobAvant = (await lire(IAI, abiJeton, "balanceOf", [bob.account.address])) as bigint;
await ecrire(bob, IAI, abiJeton, "approve", [JEU, parseEther("10")]);
await ecrire(bob, JEU, abiJeu, "voter", [id, 1, parseEther("10")]);
await ecrire(carole, IAI, abiJeton, "approve", [JEU, parseEther("20")]);
await ecrire(carole, JEU, abiJeu, "voter", [id, 2, parseEther("20")]);

console.log("5. On avance le temps de 5 minutes, Alice révèle");
await lecteur.request({ method: "evm_increaseTime" as any, params: [301] as any });
await lecteur.request({ method: "evm_mine" as any, params: [] as any });
await ecrire(alice, JEU, abiJeu, "reveler", [id, 1, sel]);
verifier(Number((await lire(JEU, abiJeu, "lireDefi", [id])).etat) === 1, "réponse révélée");

console.log("6. Bob réclame ses gains");
const gains = (await lire(JEU, abiJeu, "montantReclamable", [id, bob.account.address])) as bigint;
await ecrire(bob, JEU, abiJeu, "reclamer", [id]);
const soldeBobApres = (await lire(IAI, abiJeton, "balanceOf", [bob.account.address])) as bigint;
verifier(gains === parseEther("28.4"), `Bob récupère ${formatEther(gains)} IAI (10 misés + 92 % des 20 de Carole)`);
verifier(soldeBobApres - soldeBobAvant === parseEther("18.4"), "Bob a gagné 18,4 IAI au total");
verifier((await lire(JEU, abiJeu, "montantReclamable", [id, carole.account.address])) === 0n, "Carole n'a rien à réclamer");

console.log("\n🎉 Parcours complet réussi !");
