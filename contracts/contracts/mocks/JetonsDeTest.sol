// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// Simule le coin d'un camarade : un ERC-20 tout simple, avec 6 décimales (comme l'USDC).
/// Sert aussi en local pour tester le jeu avec plusieurs jetons.
contract JetonCamarade is ERC20 {
    constructor(string memory nom, string memory symbole) ERC20(nom, symbole) {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function creer(address a, uint256 montant) external {
        _mint(a, montant);
    }
}

/// Un jeton "piégé" qui garde 1 % de chaque transfert : IsitAI doit le refuser.
contract JetonAFrais is ERC20 {
    constructor() ERC20("Jeton a frais", "FRAIS") {}

    function creer(address a, uint256 montant) external {
        _mint(a, montant);
    }

    function _update(address de, address a, uint256 montant) internal override {
        if (de != address(0) && a != address(0)) {
            uint256 frais = montant / 100;
            super._update(de, address(0), frais); // brûle 1 %
            montant -= frais;
        }
        super._update(de, a, montant);
    }
}
