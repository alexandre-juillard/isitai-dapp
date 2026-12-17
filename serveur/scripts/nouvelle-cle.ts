// Génère une nouvelle clé pour le serveur de modération (à utiliser sur Sepolia).
// Copiez la clé privée dans .env (MODERATEUR_CLE_PRIVEE) et l'adresse dans
// contracts/ignition/parametres/sepolia.json ("signataire").
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const cle = generatePrivateKey();
console.log("Adresse (publique, à mettre dans sepolia.json) :", privateKeyToAccount(cle).address);
console.log("Clé privée (SECRÈTE, à mettre dans .env)       :", cle);
console.log("\nCette clé ne contient aucun fonds et n'en a pas besoin : elle sert seulement à signer.");
