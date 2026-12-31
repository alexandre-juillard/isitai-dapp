import "dotenv/config";
import { privateKeyToAccount } from "viem/accounts";

function lire(nom: string, defaut?: string): string {
  const valeur = process.env[nom] ?? defaut;
  if (valeur === undefined || valeur === "") {
    throw new Error(`Variable ${nom} manquante : copiez .env.example en .env et remplissez-la.`);
  }
  return valeur;
}

export const PORT = Number(process.env.PORT ?? 8787);

/** Clé privée du serveur : elle signe les certificats de modération. Jamais celle de votre MetaMask ! */
export const compteModeration = privateKeyToAccount(lire("MODERATEUR_CLE_PRIVEE") as `0x${string}`);

/**
 * "claude"     : chaque image est analysée par Claude (nécessite des identifiants Anthropic).
 * "desactivee" : tout est accepté. Autorisé UNIQUEMENT sur la blockchain locale (chainId 31337).
 */
export const MODE_MODERATION = lire("MODERATION", "claude") as "claude" | "desactivee";

/** JWT Pinata. Vide : les images sont stockées sur le disque du serveur (pratique en local). */
export const PINATA_JWT = process.env.PINATA_JWT ?? "";

// 4 Mo : Vercel refuse les requêtes de plus de 4,5 Mo (image + champs du formulaire)
export const TAILLE_MAX_OCTETS = 4 * 1024 * 1024;
export const LIMITE_PAR_HEURE = Number(process.env.LIMITE_PAR_HEURE ?? 30);
export const VALIDITE_CERTIFICAT_S = 60 * 60; // le certificat doit être utilisé dans l'heure
