import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PINATA_JWT } from "./config.js";

const DOSSIER_LOCAL = join(dirname(fileURLToPath(import.meta.url)), "..", "donnees", "images");

/**
 * Publie l'image (déjà modérée) et renvoie son identifiant.
 *  - Avec PINATA_JWT : envoi sur IPFS, l'identifiant est le CID (ex. "bafkrei…").
 *  - Sans : stockage sur le disque du serveur, identifiant "local-<sha256>" (développement uniquement).
 */
export async function publierImage(image: Buffer): Promise<string> {
  if (!PINATA_JWT) {
    const nom = `local-${createHash("sha256").update(image).digest("hex")}`;
    await mkdir(DOSSIER_LOCAL, { recursive: true });
    await writeFile(join(DOSSIER_LOCAL, `${nom}.webp`), image);
    return nom;
  }

  const formulaire = new FormData();
  formulaire.append("file", new Blob([new Uint8Array(image)], { type: "image/webp" }), "image.webp");
  formulaire.append("network", "public");

  const reponse = await fetch("https://uploads.pinata.cloud/v3/files", {
    method: "POST",
    headers: { Authorization: `Bearer ${PINATA_JWT}` },
    body: formulaire,
  });
  if (!reponse.ok) throw new Error(`Pinata a répondu ${reponse.status} : ${await reponse.text()}`);
  const { data } = (await reponse.json()) as { data: { cid: string } };
  return data.cid;
}

/** Lit une image stockée localement (mode sans Pinata). */
export async function lireImageLocale(nom: string): Promise<Buffer | null> {
  if (!/^local-[0-9a-f]{64}$/.test(nom)) return null; // empêche de lire d'autres fichiers du disque
  return readFile(join(DOSSIER_LOCAL, `${nom}.webp`)).catch(() => null);
}
