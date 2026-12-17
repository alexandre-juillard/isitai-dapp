// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title Jeton IAI : la monnaie de jeu d'IsitAI (sans valeur marchande)
/// @notice N'importe qui peut récupérer 100 IAI gratuits toutes les 24 h via le robinet.
contract JetonIAI is ERC20, Ownable {
    uint256 public constant MONTANT_ROBINET = 100 ether; // 100 IAI (18 décimales, comme l'ETH)
    uint256 public constant DELAI_ROBINET = 1 days;

    mapping(address => uint256) public dernierPassage;

    error RobinetTropTot(uint256 disponibleA);

    constructor() ERC20("IsitAI Token", "IAI") Ownable(msg.sender) {}

    /// @notice Recevoir 100 IAI gratuits (une fois par 24 h).
    function robinet() external {
        uint256 prochain = dernierPassage[msg.sender] + DELAI_ROBINET;
        if (dernierPassage[msg.sender] != 0 && block.timestamp < prochain) revert RobinetTropTot(prochain);
        dernierPassage[msg.sender] = block.timestamp;
        _mint(msg.sender, MONTANT_ROBINET);
    }

    /// @notice Le propriétaire peut créer des jetons (ex. pour récompenser un événement).
    function creer(address a, uint256 montant) external onlyOwner {
        _mint(a, montant);
    }
}
