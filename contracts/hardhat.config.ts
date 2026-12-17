import hardhatToolboxViemPlugin from "@nomicfoundation/hardhat-toolbox-viem";
import { configVariable, defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatToolboxViemPlugin],
  solidity: {
    profiles: {
      default: {
        version: "0.8.28",
      },
      production: {
        version: "0.8.28",
        settings: {
          optimizer: { enabled: true, runs: 200 },
        },
      },
    },
  },
  networks: {
    // Blockchain simulée en mémoire, utilisée par les tests
    hardhatMainnet: {
      type: "edr-simulated",
      chainType: "l1",
    },
    // Nœud local lancé avec `npx hardhat node` (pour brancher le frontend)
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
    // Testnet public Sepolia, via votre point d'accès QuickNode.
    // Les deux valeurs sont lues dans le keystore chiffré de Hardhat
    // (voir le README : `npx hardhat keystore set ...`), jamais en clair dans le code.
    sepolia: {
      type: "http",
      chainType: "l1",
      url: configVariable("SEPOLIA_RPC_URL"),
      accounts: [configVariable("SEPOLIA_PRIVATE_KEY")],
    },
  },
  // Facultatif : publier le code source sur Etherscan (`npm run verify:sepolia`)
  verify: {
    etherscan: {
      apiKey: configVariable("ETHERSCAN_API_KEY"),
    },
  },
});
