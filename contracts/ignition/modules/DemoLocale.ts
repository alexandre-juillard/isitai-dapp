import { buildModule } from "@nomicfoundation/hardhat-ignition/modules";
import { parseUnits } from "viem";
import IsitAIModule from "./IsitAI.js";

// Pour le développement local uniquement : ajoute un faux « coin de camarade »
// (CamaCoin, 6 décimales, que n'importe qui peut créer) pour tester le jeu multi-jetons.
export default buildModule("DemoLocaleModule", (m) => {
  const { iai, jeu } = m.useModule(IsitAIModule);
  const camacoin = m.contract("JetonCamarade", ["CamaCoin", "CAMA"]);
  m.call(jeu, "configurerJeton", [camacoin, parseUnits("1", 6), parseUnits("100", 6), parseUnits("2", 6)], {
    id: "autoriser_CAMA",
  });
  return { iai, jeu, camacoin };
});
