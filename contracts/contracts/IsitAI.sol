// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title IsitAI : « Est-ce une image IA ? »
/// @notice Un auteur publie une image en cachant la réponse (IA ou humain). Les joueurs misent
///         sur leur intuition dans un jeton ERC-20 autorisé. L'auteur révèle ensuite la réponse :
///         les gagnants récupèrent leur mise plus une part des mises perdantes.
///
/// Cycle de vie d'un défi :
///   publier ──► [votes ouverts] ──finVotes──► [révélation] ──finRevelation──► expiré
///                   │                            │
///                   └── annuler (modérateur)     └── reveler (auteur) ──► réclamer les gains
contract IsitAI is Ownable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    // =====================================================================
    // Types
    // =====================================================================

    enum Reponse {
        Aucune, // 0 : pas de réponse / pas de vote
        IA, // 1
        Humain // 2
    }

    enum Etat {
        Ouvert, // publié, pas encore révélé
        Revele, // l'auteur a révélé la réponse
        Annule // annulé par un modérateur
    }

    /// Réglages propres à chaque jeton accepté (les jetons n'ont pas tous la même "valeur").
    struct ConfigJeton {
        bool autorise;
        uint256 miseMin;
        uint256 miseMax;
        uint256 caution;
    }

    struct Defi {
        address auteur;
        address jeton; // jeton dans lequel tout le défi est misé
        string imageCid; // image sur IPFS
        bytes32 empreinte; // keccak256(abi.encode(reponse, sel)) : la réponse cachée
        uint64 finVotes;
        uint64 finRevelation;
        Etat etat;
        Reponse reponse; // connue seulement après révélation
        uint16 commissionBps; // figées à la publication : les règles ne changent pas en cours de partie
        uint16 bonusAuteurBps;
        uint256 caution;
        uint256 totalIA;
        uint256 totalHumain;
        uint32 nbVotes;
    }

    struct Vote {
        Reponse choix;
        bool reclame;
        uint256 mise;
    }

    // =====================================================================
    // Stockage
    // =====================================================================

    Defi[] private defis;
    mapping(uint256 => mapping(address => Vote)) public votes;

    mapping(address => ConfigJeton) public configJetons;
    address[] private listeJetons;

    /// Adresse du serveur de modération : il signe un certificat pour chaque image acceptée.
    address public signataireModeration;
    /// Modérateurs humains : peuvent annuler un défi signalé.
    mapping(address => bool) public estModerateur;
    /// Une image (CID) ne peut servir qu'une fois : empêche de rejouer un certificat.
    mapping(bytes32 => bool) public cidUtilise;

    address public tresorerie;
    uint16 public commissionBps = 300; // 3 % des mises perdantes
    uint16 public bonusAuteurBps = 500; // 5 % des mises perdantes pour l'auteur
    uint16 public constant PRELEVEMENT_MAX_BPS = 2000; // commission + bonus ≤ 20 %

    uint64 public dureeMin = 5 minutes;
    uint64 public dureeMax = 7 days;
    uint64 public delaiRevelation = 1 days;

    bytes32 private constant CERTIFICAT_TYPEHASH =
        keccak256("Certificat(address auteur,string imageCid,uint256 expiration)");

    // =====================================================================
    // Événements
    // =====================================================================

    event DefiPublie(uint256 indexed id, address indexed auteur, address indexed jeton, string imageCid, uint64 finVotes);
    event VoteEnregistre(uint256 indexed id, address indexed joueur, Reponse choix, uint256 mise);
    event DefiProlonge(uint256 indexed id, uint64 finVotes);
    event ReponseRevelee(uint256 indexed id, Reponse reponse);
    event DefiAnnule(uint256 indexed id, address indexed par, string motif);
    event GainsReclames(uint256 indexed id, address indexed joueur, uint256 montant);
    event JetonConfigure(address indexed jeton, bool autorise, uint256 miseMin, uint256 miseMax, uint256 caution);

    // =====================================================================
    // Erreurs
    // =====================================================================

    error JetonNonAutorise(address jeton);
    error JetonNonStandard(); // ex. jeton qui prélève des frais à chaque transfert
    error ParametreInvalide();
    error DureeInvalide(uint64 duree, uint64 min, uint64 max);
    error CertificatInvalide();
    error CertificatExpire();
    error ImageDejaUtilisee();
    error DefiInexistant(uint256 id);
    error MauvaisEtat();
    error VotesFermes();
    error VotesEncoreOuverts();
    error RevelationTerminee();
    error PasAutorise();
    error AuteurNePeutPasVoter();
    error DejaVote();
    error MiseHorsLimites(uint256 mise, uint256 min, uint256 max);
    error MauvaiseReponse();
    error RienAReclamer();

    // =====================================================================
    // Constructeur et modificateurs
    // =====================================================================

    constructor(address signataire, address tresorerie_) Ownable(msg.sender) EIP712("IsitAI", "1") {
        if (signataire == address(0) || tresorerie_ == address(0)) revert ParametreInvalide();
        signataireModeration = signataire;
        tresorerie = tresorerie_;
    }

    modifier defiExiste(uint256 id) {
        if (id >= defis.length) revert DefiInexistant(id);
        _;
    }

    // =====================================================================
    // 1. Publier un défi
    // =====================================================================

    /// @notice Publier une image (déjà modérée et envoyée sur IPFS par le serveur).
    /// @param jeton      Jeton ERC-20 (autorisé) dans lequel le défi est misé.
    /// @param imageCid   CID IPFS de l'image.
    /// @param empreinte  keccak256(abi.encode(uint8 reponse, bytes32 sel)) ; le sel doit être ALÉATOIRE,
    ///                   sinon il suffirait d'essayer les 2 réponses possibles pour la deviner.
    /// @param dureeVotes Durée des votes, en secondes.
    /// @param expiration Date limite du certificat de modération.
    /// @param signature  Certificat signé par le serveur de modération.
    function publier(
        address jeton,
        string calldata imageCid,
        bytes32 empreinte,
        uint64 dureeVotes,
        uint256 expiration,
        bytes calldata signature
    ) external nonReentrant returns (uint256 id) {
        ConfigJeton memory config = configJetons[jeton];
        if (!config.autorise) revert JetonNonAutorise(jeton);
        if (dureeVotes < dureeMin || dureeVotes > dureeMax) revert DureeInvalide(dureeVotes, dureeMin, dureeMax);
        if (empreinte == bytes32(0)) revert ParametreInvalide();

        _verifierCertificat(msg.sender, imageCid, expiration, signature);

        uint64 finVotes = uint64(block.timestamp) + dureeVotes;
        id = defis.length;
        Defi storage d = defis.push();
        d.auteur = msg.sender;
        d.jeton = jeton;
        d.imageCid = imageCid;
        d.empreinte = empreinte;
        d.finVotes = finVotes;
        d.finRevelation = finVotes + delaiRevelation;
        d.commissionBps = commissionBps;
        d.bonusAuteurBps = bonusAuteurBps;
        d.caution = config.caution;

        _recevoir(jeton, msg.sender, config.caution);

        emit DefiPublie(id, msg.sender, jeton, imageCid, finVotes);
    }

    /// Vérifie que le serveur de modération a bien signé (auteur, imageCid, expiration).
    function _verifierCertificat(
        address auteur,
        string calldata imageCid,
        uint256 expiration,
        bytes calldata signature
    ) private {
        if (block.timestamp > expiration) revert CertificatExpire();
        bytes32 cle = keccak256(bytes(imageCid));
        if (cidUtilise[cle]) revert ImageDejaUtilisee();
        cidUtilise[cle] = true;

        bytes32 hash = _hashTypedDataV4(keccak256(abi.encode(CERTIFICAT_TYPEHASH, auteur, cle, expiration)));
        if (ECDSA.recover(hash, signature) != signataireModeration) revert CertificatInvalide();
    }

    // =====================================================================
    // 2. Voter
    // =====================================================================

    /// @notice Miser sur « IA » ou « Humain ». Il faut d'abord autoriser le contrat
    ///         à prélever la mise : `jeton.approve(adresseIsitAI, mise)`.
    function voter(uint256 id, Reponse choix, uint256 mise) external nonReentrant defiExiste(id) {
        Defi storage d = defis[id];
        if (d.etat != Etat.Ouvert) revert MauvaisEtat();
        if (block.timestamp >= d.finVotes) revert VotesFermes();
        if (msg.sender == d.auteur) revert AuteurNePeutPasVoter();
        if (choix == Reponse.Aucune) revert MauvaiseReponse();
        if (votes[id][msg.sender].mise != 0) revert DejaVote();

        ConfigJeton memory config = configJetons[d.jeton];
        if (mise < config.miseMin || mise > config.miseMax) revert MiseHorsLimites(mise, config.miseMin, config.miseMax);

        votes[id][msg.sender] = Vote({choix: choix, reclame: false, mise: mise});
        if (choix == Reponse.IA) d.totalIA += mise;
        else d.totalHumain += mise;
        d.nbVotes += 1;

        _recevoir(d.jeton, msg.sender, mise);

        emit VoteEnregistre(id, msg.sender, choix, mise);
    }

    // =====================================================================
    // 3. Le compte à rebours : l'auteur peut le prolonger (jamais le raccourcir)
    // =====================================================================

    function prolonger(uint256 id, uint64 nouvelleFinVotes) external defiExiste(id) {
        Defi storage d = defis[id];
        if (msg.sender != d.auteur) revert PasAutorise();
        if (d.etat != Etat.Ouvert) revert MauvaisEtat();
        if (block.timestamp >= d.finVotes) revert VotesFermes();
        if (nouvelleFinVotes <= d.finVotes || nouvelleFinVotes > block.timestamp + dureeMax) {
            revert ParametreInvalide();
        }

        d.finVotes = nouvelleFinVotes;
        d.finRevelation = nouvelleFinVotes + delaiRevelation;
        emit DefiProlonge(id, nouvelleFinVotes);
    }

    // =====================================================================
    // 4. Révéler la réponse
    // =====================================================================

    function reveler(uint256 id, Reponse reponse, bytes32 sel) external nonReentrant defiExiste(id) {
        Defi storage d = defis[id];
        if (msg.sender != d.auteur) revert PasAutorise();
        if (d.etat != Etat.Ouvert) revert MauvaisEtat();
        if (block.timestamp < d.finVotes) revert VotesEncoreOuverts();
        if (block.timestamp > d.finRevelation) revert RevelationTerminee();
        if (reponse == Reponse.Aucune || keccak256(abi.encode(reponse, sel)) != d.empreinte) {
            revert MauvaiseReponse();
        }

        d.etat = Etat.Revele;
        d.reponse = reponse;

        (uint256 totalGagnants, uint256 totalPerdants) = _totaux(d);
        uint256 commission;
        uint256 bonus;
        if (totalGagnants > 0) {
            commission = (totalPerdants * d.commissionBps) / 10_000;
            bonus = (totalPerdants * d.bonusAuteurBps) / 10_000;
        }

        emit ReponseRevelee(id, reponse);

        IERC20 jeton = IERC20(d.jeton);
        if (commission > 0) jeton.safeTransfer(tresorerie, commission);
        jeton.safeTransfer(d.auteur, d.caution + bonus); // l'auteur récupère sa caution + son bonus
    }

    // =====================================================================
    // 5. Modération humaine
    // =====================================================================

    /// @notice Annuler un défi signalé : les joueurs sont remboursés, la caution est confisquée.
    ///         Possible seulement jusqu'à la fin du délai de révélation : ensuite, le défi est expiré et
    ///         les joueurs ont peut-être déjà réclamé leur part de caution (elle serait versée deux fois).
    function annuler(uint256 id, string calldata motif) external nonReentrant defiExiste(id) {
        if (!estModerateur[msg.sender] && msg.sender != owner()) revert PasAutorise();
        Defi storage d = defis[id];
        if (d.etat != Etat.Ouvert) revert MauvaisEtat();
        if (block.timestamp > d.finRevelation) revert RevelationTerminee();

        d.etat = Etat.Annule;
        emit DefiAnnule(id, msg.sender, motif);
        IERC20(d.jeton).safeTransfer(tresorerie, d.caution);
    }

    // =====================================================================
    // 6. Réclamer ses gains (modèle "pull" : chacun vient chercher son dû)
    // =====================================================================

    function reclamer(uint256 id) external nonReentrant defiExiste(id) {
        uint256 montant = montantReclamable(id, msg.sender);
        if (montant == 0) revert RienAReclamer();

        votes[id][msg.sender].reclame = true;
        emit GainsReclames(id, msg.sender, montant);
        IERC20(defis[id].jeton).safeTransfer(msg.sender, montant);
    }

    /// @notice Combien `joueur` peut réclamer sur le défi `id` (0 si rien).
    function montantReclamable(uint256 id, address joueur) public view defiExiste(id) returns (uint256) {
        Defi storage d = defis[id];
        Vote memory v = votes[id][joueur];
        if (v.mise == 0 || v.reclame) return 0;

        if (d.etat == Etat.Annule) return v.mise; // remboursement

        if (d.etat == Etat.Revele) {
            (uint256 totalGagnants, uint256 totalPerdants) = _totaux(d);
            if (totalGagnants == 0) return v.mise; // personne n'a trouvé : tout le monde est remboursé
            if (v.choix != d.reponse) return 0; // perdu
            uint256 prelevement = (totalPerdants * (d.commissionBps + d.bonusAuteurBps)) / 10_000;
            return v.mise + ((totalPerdants - prelevement) * v.mise) / totalGagnants;
        }

        // Ouvert : réclamable seulement si l'auteur n'a jamais révélé (défi expiré).
        // Les joueurs sont remboursés et se partagent la caution de l'auteur.
        if (block.timestamp > d.finRevelation) {
            return v.mise + (d.caution * v.mise) / (d.totalIA + d.totalHumain);
        }
        return 0;
    }

    /// @notice Défi expiré sans aucun vote : la caution part à la trésorerie (sinon elle resterait bloquée).
    function solderDefiExpire(uint256 id) external nonReentrant defiExiste(id) {
        Defi storage d = defis[id];
        if (d.etat != Etat.Ouvert || block.timestamp <= d.finRevelation || d.nbVotes != 0) revert MauvaisEtat();
        d.etat = Etat.Annule;
        emit DefiAnnule(id, msg.sender, "expire sans vote");
        IERC20(d.jeton).safeTransfer(tresorerie, d.caution);
    }

    // =====================================================================
    // 7. Lecture
    // =====================================================================

    function nombreDefis() external view returns (uint256) {
        return defis.length;
    }

    function lireDefi(uint256 id) external view defiExiste(id) returns (Defi memory) {
        return defis[id];
    }

    /// @notice Une page de défis, du plus récent au plus ancien.
    function lireDefisRecents(uint256 depart, uint256 nombre) external view returns (Defi[] memory page) {
        uint256 total = defis.length;
        if (depart >= total) return new Defi[](0);
        uint256 restant = total - depart;
        uint256 taille = nombre < restant ? nombre : restant;
        page = new Defi[](taille);
        for (uint256 i = 0; i < taille; i++) {
            page[i] = defis[total - 1 - depart - i];
        }
    }

    function jetons() external view returns (address[] memory) {
        return listeJetons;
    }

    // =====================================================================
    // 8. Administration
    // =====================================================================

    /// @notice Autoriser (ou mettre à jour) un jeton : n'ajoutez que des jetons ERC-20 dont vous avez lu le code !
    function configurerJeton(address jeton, uint256 miseMin, uint256 miseMax, uint256 caution) external onlyOwner {
        if (jeton == address(0) || miseMin == 0 || miseMin > miseMax) revert ParametreInvalide();
        if (!configJetons[jeton].autorise && configJetons[jeton].miseMax == 0) listeJetons.push(jeton);
        configJetons[jeton] = ConfigJeton({autorise: true, miseMin: miseMin, miseMax: miseMax, caution: caution});
        emit JetonConfigure(jeton, true, miseMin, miseMax, caution);
    }

    /// @notice Retirer un jeton : plus de nouveaux défis, les défis en cours continuent normalement.
    function retirerJeton(address jeton) external onlyOwner {
        ConfigJeton storage c = configJetons[jeton];
        c.autorise = false;
        emit JetonConfigure(jeton, false, c.miseMin, c.miseMax, c.caution);
    }

    function definirDurees(uint64 min, uint64 max, uint64 revelation) external onlyOwner {
        if (min == 0 || min > max || revelation == 0) revert ParametreInvalide();
        dureeMin = min;
        dureeMax = max;
        delaiRevelation = revelation;
    }

    function definirPrelevements(uint16 commission, uint16 bonusAuteur) external onlyOwner {
        if (uint256(commission) + bonusAuteur > PRELEVEMENT_MAX_BPS) revert ParametreInvalide();
        commissionBps = commission;
        bonusAuteurBps = bonusAuteur;
    }

    function definirModerateur(address compte, bool actif) external onlyOwner {
        estModerateur[compte] = actif;
    }

    function definirSignataire(address signataire) external onlyOwner {
        if (signataire == address(0)) revert ParametreInvalide();
        signataireModeration = signataire;
    }

    function definirTresorerie(address tresorerie_) external onlyOwner {
        if (tresorerie_ == address(0)) revert ParametreInvalide();
        tresorerie = tresorerie_;
    }

    // =====================================================================
    // Outils internes
    // =====================================================================

    function _totaux(Defi storage d) private view returns (uint256 gagnants, uint256 perdants) {
        return d.reponse == Reponse.IA ? (d.totalIA, d.totalHumain) : (d.totalHumain, d.totalIA);
    }

    /// Prélève `montant` et vérifie que le contrat a VRAIMENT reçu ce montant
    /// (refuse les jetons qui prélèvent des frais ou modifient les soldes en douce).
    function _recevoir(address jeton, address de, uint256 montant) private {
        if (montant == 0) return;
        IERC20 t = IERC20(jeton);
        uint256 avant = t.balanceOf(address(this));
        t.safeTransferFrom(de, address(this), montant);
        if (t.balanceOf(address(this)) - avant != montant) revert JetonNonStandard();
    }
}
