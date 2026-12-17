import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { parseEther } from "viem";

// Déploie le jeton IAI et le jeu, puis autorise IAI comme premier jeton de mise.
// Paramètres (fichier JSON passé avec --parameters) :
//   signataire : adresse du serveur de modération (celle affichée par `npm run nouvelle-cle` dans serveur/)
//   tresorerie : adresse qui reçoit commissions et cautions confisquées
export default buildModule("IsitAIModule", (m) => {
  const signataire = m.getParameter<string>("signataire");
  const tresorerie = m.getParameter<string>("tresorerie");

  const iai = m.contract("JetonIAI");
  const jeu = m.contract("IsitAI", [signataire, tresorerie]);

  // IAI : mises de 1 à 50 IAI, caution de 5 IAI pour publier
  m.call(jeu, "configurerJeton", [iai, parseEther("1"), parseEther("50"), parseEther("5")], {
    id: "autoriser_IAI",
  });

  return { iai, jeu };
});
