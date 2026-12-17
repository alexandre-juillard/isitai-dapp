import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, type Address } from "viem";
import { compteModeration, VALIDITE_CERTIFICAT_S } from "./config.js";

const DEPLOIEMENTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "contracts", "ignition", "deployments");

/**
 * Adresse du contrat IsitAI sur une chaîne donnée : variable ISITAI_ADRESSE_<chainId>
 * ou, à défaut, le fichier écrit par Hardhat Ignition lors du déploiement.
 */
export function adresseJeu(chainId: number): Address | null {
  const variable = process.env[`ISITAI_ADRESSE_${chainId}`];
  if (variable) return getAddress(variable);
  const fichier = join(DEPLOIEMENTS, `chain-${chainId}`, "deployed_addresses.json");
  if (!existsSync(fichier)) return null;
  const adresse = JSON.parse(readFileSync(fichier, "utf8"))["IsitAIModule#IsitAI"];
  return adresse ? getAddress(adresse) : null;
}

/**
 * Signe le certificat EIP-712 que le contrat vérifie dans `publier()`.
 * Il lie l'image (imageCid) à SON auteur et expire au bout d'une heure :
 * personne d'autre ne peut le réutiliser.
 */
export async function signerCertificat(chainId: number, jeu: Address, auteur: Address, imageCid: string) {
  const expiration = BigInt(Math.floor(Date.now() / 1000) + VALIDITE_CERTIFICAT_S);
  const signature = await compteModeration.signTypedData({
    domain: { name: "IsitAI", version: "1", chainId, verifyingContract: jeu },
    types: {
      Certificat: [
        { name: "auteur", type: "address" },
        { name: "imageCid", type: "string" },
        { name: "expiration", type: "uint256" },
      ],
    },
    primaryType: "Certificat",
    message: { auteur, imageCid, expiration },
  });
  return { expiration: expiration.toString(), signature };
}
