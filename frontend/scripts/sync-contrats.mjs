// Copie les ABI et les adresses déployées du dossier `contracts` vers `src/contrats.generated.ts`.
// Lancé automatiquement avant `npm run dev` et `npm run build`.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ici = dirname(fileURLToPath(import.meta.url));
const contrats = join(ici, "..", "..", "contracts");
const sortie = join(ici, "..", "src", "contrats.generated.ts");

function abi(fichier, nom) {
  const chemin = join(contrats, "artifacts", "contracts", fichier, `${nom}.json`);
  if (!existsSync(chemin) && existsSync(sortie)) {
    // Ex. sur Vercel : seul le dossier frontend/ est disponible, on garde le fichier déjà généré (suivi par Git).
    console.log(`ℹ️  ${nom} introuvable : on garde src/contrats.generated.ts tel quel.`);
    process.exit(0);
  }
  if (!existsSync(chemin)) {
    console.error(`❌ ${nom} introuvable. Lancez d'abord \`npm run compile\` dans contracts/.`);
    process.exit(1);
  }
  return JSON.parse(readFileSync(chemin, "utf8")).abi;
}

// ignition/deployments/chain-<id>/deployed_addresses.json
const adresses = {};
const dossier = join(contrats, "ignition", "deployments");
if (existsSync(dossier)) {
  for (const nom of readdirSync(dossier)) {
    const chain = nom.match(/^chain-(\d+)$/)?.[1];
    const fichier = join(dossier, nom, "deployed_addresses.json");
    if (!chain || !existsSync(fichier)) continue;
    const d = JSON.parse(readFileSync(fichier, "utf8"));
    if (!d["IsitAIModule#IsitAI"]) continue;
    adresses[chain] = {
      jeu: d["IsitAIModule#IsitAI"],
      iai: d["IsitAIModule#JetonIAI"],
      ...(d["DemoLocaleModule#JetonCamarade"] ? { camacoin: d["DemoLocaleModule#JetonCamarade"] } : {}),
    };
  }
}

writeFileSync(
  sortie,
  `// Fichier généré par scripts/sync-contrats.mjs : ne pas modifier à la main.
export const isitAiAbi = ${JSON.stringify(abi("IsitAI.sol", "IsitAI"))} as const;

/** ABI d'un ERC-20 (celle du jeton IAI, qui ajoute robinet() et creer()). */
export const jetonAbi = ${JSON.stringify(abi("JetonIAI.sol", "JetonIAI"))} as const;

/** ABI du faux coin de camarade (démo locale) : creer() est ouvert à tous. */
export const jetonCamaradeAbi = ${JSON.stringify(abi("mocks/JetonsDeTest.sol", "JetonCamarade"))} as const;

type Adresse = \`0x\${string}\`;
export const deploiements: Record<number, { jeu: Adresse; iai: Adresse; camacoin?: Adresse }> = ${JSON.stringify(adresses, null, 2)};
`,
);

const chaines = Object.keys(adresses);
console.log(`✅ ABI synchronisées. Déploiements trouvés : ${chaines.length ? chaines.join(", ") : "aucun (déployez d'abord les contrats)"}`);
