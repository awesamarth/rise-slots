// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "forge-std/Script.sol";
import "../src/RCT.sol";
import "../src/SlotMachine.sol";

contract DeployScript is Script {
    function run() external {
        address vrfCoordinator = 0xc0d49A572cF25aC3e9ae21B939e8B619b39291Ea;

        vm.startBroadcast();

        // Deploy SlotMachine first with temporary RCT address
        SlotMachine slotMachine = new SlotMachine(
            vrfCoordinator,
            address(0) // temporary, will set later
        );

        // Deploy RCT with SlotMachine address (mints 10M RCT to SlotMachine)
        RCT rct = new RCT(address(slotMachine));

        // Update SlotMachine's RCT token reference
        slotMachine.setRCTToken(address(rct));

        vm.stopBroadcast();

        console.log("RCT deployed at:", address(rct));
        console.log("SlotMachine deployed at:", address(slotMachine));
    }
}
