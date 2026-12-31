import Anthropic from "@anthropic-ai/sdk";
import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getAddress, isAddress } from "viem";
import { adresseJeu, signerCertificat } from "./certificat.js";
import { compteModeration, LIMITE_PAR_HEURE, MODE_MODERATION, PINATA_JWT, PORT, TAILLE_MAX_OCTETS } from "./config.js";
import { nettoyerImage } from "./image.js";
import { modererAvecClaude, type Verdict } from "./moderation.js";
import { lireImageLocale, publierImage } from "./stockage.js";

const CHAINE_LOCALE = 31337;
const app = new Hono();

// --- Limite simple : N images par heure et par adresse IP (en mémoire) ---
const envois = new Map<string, number[]>();
function tropDEnvois(ip: string): boolean {
  const ilYAUneHeure = Date.now() - 3_600_000;
  const recents = (envois.get(ip) ?? []).filter((t) => t > ilYAUneHeure);
  recents.push(Date.now());
  envois.set(ip, recents);
  return recents.length > LIMITE_PAR_HEURE;
}

app.get("/api/sante", (c) =>
  c.json({ ok: true, moderation: MODE_MODERATION, stockage: PINATA_JWT ? "ipfs" : "local", signataire: compteModeration.address }),
);

/**
 * POST /api/moderer  (formulaire multipart : image, auteur, chainId)
 * 1. nettoie l'image  2. la fait analyser  3. la publie  4. signe le certificat
 */
/** Adresse IP du visiteur : fournie par Vercel dans x-forwarded-for, sinon lue sur la connexion (local). */
function adresseIp(c: Context): string {
  const transmise = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (transmise) return transmise;
  try {
    return getConnInfo(c).remote.address ?? "inconnue";
  } catch {
    return "inconnue";
  }
}

app.post("/api/moderer", bodyLimit({ maxSize: TAILLE_MAX_OCTETS + 100_000 }), async (c) => {
  const ip = adresseIp(c);
  if (tropDEnvois(ip)) return c.json({ erreur: "Trop d'envois, réessayez dans une heure." }, 429);

  const corps = await c.req.parseBody();
  const fichier = corps.image;
  const auteur = String(corps.auteur ?? "");
  const chainId = Number(corps.chainId);

  if (!(fichier instanceof File)) return c.json({ erreur: "Aucune image reçue." }, 400);
  if (fichier.size > TAILLE_MAX_OCTETS) return c.json({ erreur: "Image trop lourde (4 Mo max)." }, 413);
  if (!isAddress(auteur)) return c.json({ erreur: "Adresse de l'auteur invalide." }, 400);

  const jeu = adresseJeu(chainId);
  if (!jeu) return c.json({ erreur: `IsitAI n'est pas déployé sur la chaîne ${chainId}.` }, 400);
  if (MODE_MODERATION === "desactivee" && chainId !== CHAINE_LOCALE) {
    return c.json({ erreur: "Modération désactivée : publication autorisée uniquement en local." }, 403);
  }

  // 1. Nettoyage (supprime les métadonnées, refuse les faux fichiers image)
  let image: Buffer;
  try {
    image = await nettoyerImage(Buffer.from(await fichier.arrayBuffer()));
  } catch {
    return c.json({ erreur: "Ce fichier n'est pas une image valide." }, 400);
  }

  // 2. Modération
  let verdict: Verdict = { acceptable: true, categorie: "aucune", raison: "Modération désactivée (local)." };
  if (MODE_MODERATION === "claude") {
    try {
      verdict = await modererAvecClaude(image);
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) {
        console.error("Identifiants Anthropic invalides : lancez `ant auth login` ou définissez ANTHROPIC_API_KEY.");
      } else if (err instanceof Anthropic.RateLimitError) {
        return c.json({ erreur: "Service de modération saturé, réessayez dans un instant." }, 503);
      } else {
        console.error("Erreur de modération :", err);
      }
      return c.json({ erreur: "Service de modération indisponible." }, 503);
    }
  }
  console.log(`[${new Date().toISOString()}] ${auteur} → ${verdict.acceptable ? "ACCEPTÉE" : `REFUSÉE (${verdict.categorie})`}`);
  if (!verdict.acceptable) {
    // L'image refusée n'est stockée NULLE PART : elle n'existe que dans la mémoire de cette requête.
    return c.json({ erreur: `Image refusée : ${verdict.raison}`, categorie: verdict.categorie }, 422);
  }

  // 3. Publication (IPFS ou disque local), puis 4. certificat signé
  try {
    const imageCid = await publierImage(image);
    const certificat = await signerCertificat(chainId, jeu, getAddress(auteur), imageCid);
    return c.json({ imageCid, ...certificat });
  } catch (err) {
    console.error("Erreur de publication :", err);
    return c.json({ erreur: "Impossible de publier l'image (IPFS)." }, 502);
  }
});

// Images stockées localement (mode développement sans Pinata)
app.get("/api/images/:nom", async (c) => {
  const image = await lireImageLocale(c.req.param("nom"));
  if (!image) return c.notFound();
  return c.body(new Uint8Array(image), 200, { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" });
});

// Sur Vercel, la plateforme appelle elle-même l'application exportée ci-dessous (une fonction par requête).
// En local (`npm start`), on lance un serveur Node classique.
if (!process.env.VERCEL) {
  serve({ fetch: app.fetch, port: PORT }, () => {
    console.log(`Serveur de modération IsitAI sur http://localhost:${PORT}`);
    console.log(`  modération : ${MODE_MODERATION}   stockage : ${PINATA_JWT ? "IPFS (Pinata)" : "disque local"}`);
    console.log(`  adresse signataire : ${compteModeration.address}`);
  });
}

export default app;
