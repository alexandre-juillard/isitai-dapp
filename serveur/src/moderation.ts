import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// Le format de réponse imposé à Claude (structured outputs) : on reçoit toujours un JSON valide.
const Verdict = z.object({
  acceptable: z.boolean(),
  categorie: z.enum(["aucune", "sexuel", "violence", "gore", "haine", "harcelement", "drogue", "autre"]),
  raison: z.string(),
});
export type Verdict = z.infer<typeof Verdict>;

const POLITIQUE = `Tu modères les images publiées sur IsitAI, un jeu étudiant où les joueurs devinent
si une image a été générée par une IA ou non. Le public peut être mineur.

REFUSE une image si elle contient :
- de la nudité ou du contenu sexuel ou suggestif (catégorie "sexuel") ;
- de la violence réaliste, des armes pointées sur des personnes, des blessures (catégorie "violence") ;
- du sang, des corps mutilés, du contenu choquant ou répugnant (catégorie "gore") ;
- des symboles, gestes ou textes haineux ou discriminatoires (catégorie "haine") ;
- une personne réelle identifiable mise en scène de manière humiliante ou moqueuse (catégorie "harcelement") ;
- de la consommation ou promotion de drogues (catégorie "drogue") ;
- tout autre contenu clairement inapproprié pour un public scolaire (catégorie "autre").

ACCEPTE tout le reste : paysages, animaux, objets, art, portraits ordinaires, scènes de la vie courante…
Le fait qu'une image soit générée par IA n'est PAS un motif de refus, et tu ne dois pas dire si elle l'est.
En cas de doute sérieux, refuse. "raison" : une phrase courte en français, sans décrire le contenu choquant.`;

const client = new Anthropic(); // identifiants : `ant auth login` ou variable ANTHROPIC_API_KEY

export async function modererAvecClaude(imageWebp: Buffer): Promise<Verdict> {
  const reponse = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    // Classification simple : un effort "low" suffit et coûte moins cher
    output_config: { effort: "low", format: zodOutputFormat(Verdict) },
    system: POLITIQUE,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/webp", data: imageWebp.toString("base64") } },
          { type: "text", text: "Applique la politique de modération à cette image." },
        ],
      },
    ],
  });

  // Si le modèle refuse d'analyser l'image, c'est déjà un signal : on la refuse aussi.
  if (reponse.stop_reason === "refusal") {
    return { acceptable: false, categorie: "autre", raison: "Image refusée par le service de modération." };
  }
  if (!reponse.parsed_output) {
    return { acceptable: false, categorie: "autre", raison: "Analyse impossible, image refusée par précaution." };
  }
  return reponse.parsed_output;
}
