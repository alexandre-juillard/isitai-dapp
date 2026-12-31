import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { network } from "hardhat";
import { encodeAbiParameters, keccak256, parseEther, parseUnits, toHex, type Address } from "viem";

const IA = 1;
const HUMAIN = 2;
const HEURE = 3600n;
const JOUR = 24n * HEURE;

/** Empreinte de la réponse cachée, calculée exactement comme dans le contrat. */
function empreinte(reponse: number, sel: `0x${string}`) {
  return keccak256(encodeAbiParameters([{ type: "uint8" }, { type: "bytes32" }], [reponse, sel]));
}

describe("IsitAI", async function () {
  const { viem, networkHelpers } = await network.create();
  const { time } = networkHelpers;
  const publicClient = await viem.getPublicClient();
  const [proprio, alice, bob, carole, dave, tresorerie, moderateur, serveur, intrus] =
    await viem.getWalletClients();
  const chainId = await publicClient.getChainId();

  async function deployer() {
    const iai = await viem.deployContract("JetonIAI");
    const camarade = await viem.deployContract("JetonCamarade", ["CamaCoin", "CAMA"]);
    const jeu = await viem.deployContract("IsitAI", [serveur.account.address, tresorerie.account.address]);

    // Jetons autorisés : IAI (mises de 1 à 50, caution 5) et CAMA (6 décimales)
    await jeu.write.configurerJeton([iai.address, parseEther("1"), parseEther("50"), parseEther("5")]);
    await jeu.write.configurerJeton([camarade.address, parseUnits("1", 6), parseUnits("100", 6), parseUnits("2", 6)]);
    await jeu.write.definirModerateur([moderateur.account.address, true]);

    // Chaque joueur reçoit des jetons et autorise le jeu à les prélever (approve)
    for (const joueur of [alice, bob, carole, dave]) {
      await iai.write.creer([joueur.account.address, parseEther("1000")]);
      await camarade.write.creer([joueur.account.address, parseUnits("1000", 6)]);
      const iaiJoueur = await viem.getContractAt("JetonIAI", iai.address, { client: { wallet: joueur } });
      const camaJoueur = await viem.getContractAt("JetonCamarade", camarade.address, { client: { wallet: joueur } });
      await iaiJoueur.write.approve([jeu.address, parseEther("1000")]);
      await camaJoueur.write.approve([jeu.address, parseUnits("1000", 6)]);
    }
    return { iai, camarade, jeu };
  }

  /** Le contrat vu par un joueur donné (ses transactions sont signées par lui). */
  const pour = (adresse: Address, joueur: typeof alice) =>
    viem.getContractAt("IsitAI", adresse, { client: { wallet: joueur } });

  /** Ce que fait le serveur de modération : signer un certificat EIP-712. */
  async function certificat(jeu: Address, auteur: Address, imageCid: string, signataire = serveur) {
    const expiration = BigInt(await time.latest()) + HEURE;
    const signature = await signataire.signTypedData({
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
    return { expiration, signature };
  }

  /** Alice publie un défi dont la vraie réponse est `reponse`. */
  async function publierDefi(jeu: Address, jeton: Address, reponse = IA, cid = "bafy-image-1", duree = HEURE) {
    const sel = toHex(crypto.getRandomValues(new Uint8Array(32)));
    const { expiration, signature } = await certificat(jeu, alice.account.address, cid);
    const jeuAlice = await pour(jeu, alice);
    await jeuAlice.write.publier([jeton, cid, empreinte(reponse, sel), duree, expiration, signature]);
    return { sel, jeuAlice };
  }

  describe("JetonIAI : le robinet", function () {
    it("donne 100 IAI, puis refuse avant 24 h", async function () {
      const { iai } = await networkHelpers.loadFixture(deployer);
      const iaiIntrus = await viem.getContractAt("JetonIAI", iai.address, { client: { wallet: intrus } });

      await iaiIntrus.write.robinet();
      assert.equal(await iai.read.balanceOf([intrus.account.address]), parseEther("100"));
      await viem.assertions.revertWithCustomError(iaiIntrus.write.robinet(), iai, "RobinetTropTot");

      await time.increase(JOUR);
      await iaiIntrus.write.robinet();
      assert.equal(await iai.read.balanceOf([intrus.account.address]), parseEther("200"));
    });
  });

  describe("publier", function () {
    it("crée le défi et prélève la caution", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      await publierDefi(jeu.address, iai.address);

      const defi = await jeu.read.lireDefi([0n]);
      assert.equal(defi.auteur.toLowerCase(), alice.account.address.toLowerCase());
      assert.equal(defi.imageCid, "bafy-image-1");
      assert.equal(await iai.read.balanceOf([jeu.address]), parseEther("5"));
    });

    it("refuse un certificat qui n'est pas signé par le serveur de modération", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { expiration, signature } = await certificat(jeu.address, alice.account.address, "bafy-x", intrus);
      const jeuAlice = await pour(jeu.address, alice);
      await viem.assertions.revertWithCustomError(
        jeuAlice.write.publier([iai.address, "bafy-x", empreinte(IA, toHex(1n, { size: 32 })), HEURE, expiration, signature]),
        jeu,
        "CertificatInvalide",
      );
    });

    it("refuse le certificat d'un autre auteur", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { expiration, signature } = await certificat(jeu.address, alice.account.address, "bafy-x");
      const jeuBob = await pour(jeu.address, bob); // Bob réutilise le certificat d'Alice
      await viem.assertions.revertWithCustomError(
        jeuBob.write.publier([iai.address, "bafy-x", empreinte(IA, toHex(1n, { size: 32 })), HEURE, expiration, signature]),
        jeu,
        "CertificatInvalide",
      );
    });

    it("refuse une image déjà publiée, un jeton non autorisé et une durée hors limites", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      await publierDefi(jeu.address, iai.address, IA, "bafy-double");
      await viem.assertions.revertWithCustomError(
        publierDefi(jeu.address, iai.address, IA, "bafy-double"),
        jeu,
        "ImageDejaUtilisee",
      );
      await viem.assertions.revertWithCustomError(
        publierDefi(jeu.address, intrus.account.address, IA, "bafy-autre"),
        jeu,
        "JetonNonAutorise",
      );
      await viem.assertions.revertWithCustomError(
        publierDefi(jeu.address, iai.address, IA, "bafy-long", 30n * JOUR),
        jeu,
        "DureeInvalide",
      );
    });
  });

  describe("voter", function () {
    it("enregistre la mise et refuse l'auteur, le double vote et les mises hors limites", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { jeuAlice } = await publierDefi(jeu.address, iai.address);
      const jeuBob = await pour(jeu.address, bob);

      await viem.assertions.emitWithArgs(
        jeuBob.write.voter([0n, IA, parseEther("10")]),
        jeu,
        "VoteEnregistre",
        [0n, bob.account.address, IA, parseEther("10")],
      );
      await viem.assertions.revertWithCustomError(jeuBob.write.voter([0n, HUMAIN, parseEther("1")]), jeu, "DejaVote");
      await viem.assertions.revertWithCustomError(
        jeuAlice.write.voter([0n, IA, parseEther("1")]),
        jeu,
        "AuteurNePeutPasVoter",
      );
      const jeuCarole = await pour(jeu.address, carole);
      await viem.assertions.revertWithCustomError(
        jeuCarole.write.voter([0n, IA, parseEther("51")]),
        jeu,
        "MiseHorsLimites",
      );
    });

    it("refuse les votes après la fin du compte à rebours", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      await publierDefi(jeu.address, iai.address);
      await time.increase(HEURE);
      const jeuBob = await pour(jeu.address, bob);
      await viem.assertions.revertWithCustomError(jeuBob.write.voter([0n, IA, parseEther("1")]), jeu, "VotesFermes");
    });
  });

  describe("prolonger le compte à rebours", function () {
    it("l'auteur peut prolonger, jamais raccourcir ; les autres ne peuvent rien", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { jeuAlice } = await publierDefi(jeu.address, iai.address);
      const fin = (await jeu.read.lireDefi([0n])).finVotes;

      await jeuAlice.write.prolonger([0n, fin + HEURE]);
      assert.equal((await jeu.read.lireDefi([0n])).finVotes, fin + HEURE);

      await viem.assertions.revertWithCustomError(jeuAlice.write.prolonger([0n, fin]), jeu, "ParametreInvalide");
      const jeuBob = await pour(jeu.address, bob);
      await viem.assertions.revertWithCustomError(jeuBob.write.prolonger([0n, fin + 2n * HEURE]), jeu, "PasAutorise");
    });
  });

  describe("révéler et réclamer", function () {
    it("partie complète : les gagnants se partagent les mises perdantes", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { sel, jeuAlice } = await publierDefi(jeu.address, iai.address, IA);
      const [jeuBob, jeuCarole, jeuDave] = await Promise.all([bob, carole, dave].map((j) => pour(jeu.address, j)));

      await jeuBob.write.voter([0n, IA, parseEther("10")]);
      await jeuCarole.write.voter([0n, IA, parseEther("30")]);
      await jeuDave.write.voter([0n, HUMAIN, parseEther("40")]);

      await viem.assertions.revertWithCustomError(jeuAlice.write.reveler([0n, IA, sel]), jeu, "VotesEncoreOuverts");
      await time.increase(HEURE);
      await viem.assertions.revertWithCustomError(jeuAlice.write.reveler([0n, HUMAIN, sel]), jeu, "MauvaiseReponse");

      // Mises perdantes : 40. Commission 3 % = 1,2 ; bonus auteur 5 % = 2 ; à partager : 36,8
      await viem.assertions.emitWithArgs(jeuAlice.write.reveler([0n, IA, sel]), jeu, "ReponseRevelee", [0n, IA]);
      assert.equal(await iai.read.balanceOf([tresorerie.account.address]), parseEther("1.2"));
      assert.equal(await iai.read.balanceOf([alice.account.address]), parseEther("1002")); // 1000 + bonus 2 (caution rendue)

      // Bob : 10 + 36,8 × 10/40 = 19,2 ; Carole : 30 + 36,8 × 30/40 = 57,6
      assert.equal(await jeu.read.montantReclamable([0n, bob.account.address]), parseEther("19.2"));
      await jeuBob.write.reclamer([0n]);
      await jeuCarole.write.reclamer([0n]);
      assert.equal(await iai.read.balanceOf([bob.account.address]), parseEther("1009.2"));
      assert.equal(await iai.read.balanceOf([carole.account.address]), parseEther("1027.6"));

      await viem.assertions.revertWithCustomError(jeuDave.write.reclamer([0n]), jeu, "RienAReclamer");
      await viem.assertions.revertWithCustomError(jeuBob.write.reclamer([0n]), jeu, "RienAReclamer");
      assert.equal(await iai.read.balanceOf([jeu.address]), 0n); // tout a été distribué
    });

    it("si personne n'a trouvé, tout le monde est remboursé", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { sel, jeuAlice } = await publierDefi(jeu.address, iai.address, HUMAIN);
      const jeuBob = await pour(jeu.address, bob);
      await jeuBob.write.voter([0n, IA, parseEther("10")]);
      await time.increase(HEURE);
      await jeuAlice.write.reveler([0n, HUMAIN, sel]);
      assert.equal(await jeu.read.montantReclamable([0n, bob.account.address]), parseEther("10"));
    });

    it("si l'auteur ne révèle jamais, les joueurs récupèrent leur mise + sa caution", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      const { sel, jeuAlice } = await publierDefi(jeu.address, iai.address);
      const [jeuBob, jeuCarole] = await Promise.all([bob, carole].map((j) => pour(jeu.address, j)));
      await jeuBob.write.voter([0n, IA, parseEther("10")]);
      await jeuCarole.write.voter([0n, HUMAIN, parseEther("40")]);

      await time.increase(HEURE + JOUR + 1n);
      await viem.assertions.revertWithCustomError(jeuAlice.write.reveler([0n, IA, sel]), jeu, "RevelationTerminee");
      // caution 5 partagée au prorata : Bob 10 + 1 ; Carole 40 + 4
      assert.equal(await jeu.read.montantReclamable([0n, bob.account.address]), parseEther("11"));
      assert.equal(await jeu.read.montantReclamable([0n, carole.account.address]), parseEther("44"));
    });
  });

  describe("modération", function () {
    it("un modérateur annule : joueurs remboursés, caution confisquée", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      await publierDefi(jeu.address, iai.address);
      const jeuBob = await pour(jeu.address, bob);
      await jeuBob.write.voter([0n, IA, parseEther("10")]);

      const jeuIntrus = await pour(jeu.address, intrus);
      await viem.assertions.revertWithCustomError(jeuIntrus.write.annuler([0n, "spam"]), jeu, "PasAutorise");

      const jeuModo = await pour(jeu.address, moderateur);
      await jeuModo.write.annuler([0n, "image inappropriée"]);
      assert.equal(await iai.read.balanceOf([tresorerie.account.address]), parseEther("5"));
      await jeuBob.write.reclamer([0n]);
      assert.equal(await iai.read.balanceOf([bob.account.address]), parseEther("1000"));
    });

    it("refuse d'annuler un défi expiré : la caution ne peut pas être versée deux fois", async function () {
      const { iai, jeu } = await networkHelpers.loadFixture(deployer);
      await publierDefi(jeu.address, iai.address);
      const [jeuBob, jeuCarole] = await Promise.all([bob, carole].map((j) => pour(jeu.address, j)));
      await jeuBob.write.voter([0n, IA, parseEther("10")]);
      await jeuCarole.write.voter([0n, HUMAIN, parseEther("40")]);

      // L'auteur ne révèle pas : Bob réclame sa mise + sa part de caution
      await time.increase(HEURE + JOUR + 1n);
      await jeuBob.write.reclamer([0n]);

      const jeuModo = await pour(jeu.address, moderateur);
      await viem.assertions.revertWithCustomError(jeuModo.write.annuler([0n, "trop tard"]), jeu, "RevelationTerminee");

      // Carole touche bien sa part, et le contrat n'a rien versé de trop
      await jeuCarole.write.reclamer([0n]);
      assert.equal(await iai.read.balanceOf([carole.account.address]), parseEther("1004"));
      assert.equal(await iai.read.balanceOf([jeu.address]), 0n);
    });
  });

  describe("plusieurs jetons", function () {
    it("un défi peut se jouer avec le coin d'un camarade", async function () {
      const { camarade, jeu } = await networkHelpers.loadFixture(deployer);
      const { sel, jeuAlice } = await publierDefi(jeu.address, camarade.address, HUMAIN);
      const [jeuBob, jeuCarole] = await Promise.all([bob, carole].map((j) => pour(jeu.address, j)));
      await jeuBob.write.voter([0n, HUMAIN, parseUnits("50", 6)]);
      await jeuCarole.write.voter([0n, IA, parseUnits("50", 6)]);

      await time.increase(HEURE);
      await jeuAlice.write.reveler([0n, HUMAIN, sel]);
      await jeuBob.write.reclamer([0n]);
      // Bob : 50 + 50 × 92 % = 96 CAMA
      assert.equal(await camarade.read.balanceOf([bob.account.address]), parseUnits("1046", 6));
    });

    it("refuse un jeton qui prélève des frais à chaque transfert", async function () {
      const { jeu } = await networkHelpers.loadFixture(deployer);
      const piege = await viem.deployContract("JetonAFrais");
      await piege.write.creer([alice.account.address, parseEther("100")]);
      const piegeAlice = await viem.getContractAt("JetonAFrais", piege.address, { client: { wallet: alice } });
      await piegeAlice.write.approve([jeu.address, parseEther("100")]);
      await jeu.write.configurerJeton([piege.address, parseEther("1"), parseEther("10"), parseEther("5")]);

      await viem.assertions.revertWithCustomError(
        publierDefi(jeu.address, piege.address),
        jeu,
        "JetonNonStandard",
      );
    });
  });
});
