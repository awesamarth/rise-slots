// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IVRFCoordinator {
    function requestRandomNumbers(
        uint32 numNumbers,
        uint256 seed
    ) external returns (uint256 requestId);
}

interface IVRFConsumer {
    function rawFulfillRandomNumbers(
        uint256 requestId,
        uint256[] memory randomNumbers
    ) external;
}

contract SlotMachine is IVRFConsumer {
    using SafeERC20 for IERC20;

    error OnlyCoordinator();
    error InsufficientTokenBalance();

    event SpinRequested(uint256 indexed requestId, address indexed player);
    event SpinResult(uint256 indexed requestId, uint8[3] result, uint256 payout);

    uint256 constant COST_PER_SPIN = 10 * 10**18; // 10 RCT

    // Payout structure based on symbol rarity
    uint256 constant CHERRY_PAYOUT = 15 * 10**18;  // 15 RCT (0-3)
    uint256 constant LEMON_PAYOUT = 30 * 10**18;   // 30 RCT (4-6)
    uint256 constant DIAMOND_PAYOUT = 100 * 10**18; // 100 RCT (7-8)
    uint256 constant LUCKY9_PAYOUT = 500 * 10**18;  // 500 RCT (9)

    IVRFCoordinator public coordinator;
    IERC20 public rctToken;
    address public owner;
    mapping(uint256 => address) public requestToPlayer;

    modifier onlyCoordinator() {
        if (msg.sender != address(coordinator)) revert OnlyCoordinator();
        _;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "Not owner");
        _;
    }

    constructor(address _coordinator, address _rctToken) {
        coordinator = IVRFCoordinator(_coordinator);
        rctToken = IERC20(_rctToken);
        owner = msg.sender;
    }

    function setRCTToken(address _rctToken) external onlyOwner {
        rctToken = IERC20(_rctToken);
    }

    // Helper function to map number to symbol ID
    function getSymbolId(uint8 num) internal pure returns (uint8) {
        if (num <= 3) return 0;  // Cherry
        if (num <= 6) return 1;  // Lemon
        if (num <= 8) return 2;  // Diamond
        return 3;                 // Lucky 9
    }

    function spin() external returns (uint256) {
        // Check player has enough RCT tokens
        if (rctToken.balanceOf(msg.sender) < COST_PER_SPIN) {
            revert InsufficientTokenBalance();
        }

        // Transfer 10 RCT from player to contract (burn/hold)
        rctToken.safeTransferFrom(msg.sender, address(this), COST_PER_SPIN);

        uint256 requestId = coordinator.requestRandomNumbers(
            3,
            uint256(keccak256(abi.encode(msg.sender, block.timestamp, block.number)))
        );

        requestToPlayer[requestId] = msg.sender;
        emit SpinRequested(requestId, msg.sender);

        return requestId;
    }

    function rawFulfillRandomNumbers(
        uint256 requestId,
        uint256[] memory randomNumbers
    ) external override onlyCoordinator {
        require(randomNumbers.length == 3, "Invalid random numbers");
        require(requestToPlayer[requestId] != address(0), "Invalid request");

        address player = requestToPlayer[requestId];

        // Map to 0-9 range (10 possible values)
        uint8[3] memory result = [
            uint8(randomNumbers[0] % 10),
            uint8(randomNumbers[1] % 10),
            uint8(randomNumbers[2] % 10)
        ];

        // Map to symbol IDs
        uint8[3] memory symbolIds = [
            getSymbolId(result[0]),
            getSymbolId(result[1]),
            getSymbolId(result[2])
        ];

        // Check if all three SYMBOLS match
        bool isWin = symbolIds[0] == symbolIds[1] && symbolIds[1] == symbolIds[2];
        uint256 payout = 0;

        if (isWin) {
            // Determine payout based on which symbol won
            if (symbolIds[0] == 0) {
                payout = CHERRY_PAYOUT;
            } else if (symbolIds[0] == 1) {
                payout = LEMON_PAYOUT;
            } else if (symbolIds[0] == 2) {
                payout = DIAMOND_PAYOUT;
            } else {
                payout = LUCKY9_PAYOUT;
            }

            rctToken.safeTransfer(player, payout);
        }

        emit SpinResult(requestId, result, payout);
        delete requestToPlayer[requestId];
    }
}
