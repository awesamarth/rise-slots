// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract RCT is ERC20 {
    mapping(address => bool) public hasMinted;
    address public immutable slotMachine;

    constructor(address _slotMachine) ERC20("RISE Casino Token", "RCT") {
        slotMachine = _slotMachine;
        // Mint 10,000,000 RCT to SlotMachine contract as house bankroll
        _mint(_slotMachine, 10_000_000 * 10**decimals());
    }

    function mintInitial() external {
        require(!hasMinted[msg.sender], "Already minted initial tokens");
        hasMinted[msg.sender] = true;
        _mint(msg.sender, 1000 * 10**decimals());

        // Auto-approve SlotMachine to spend user's RCT tokens
        _approve(msg.sender, slotMachine, type(uint256).max);
    }

    function faucet() external {
        require(balanceOf(msg.sender) == 0, "Balance must be 0 to use faucet");
        _mint(msg.sender, 1000 * 10**decimals());
    }
}
