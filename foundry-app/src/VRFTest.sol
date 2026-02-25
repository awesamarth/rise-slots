// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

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

contract VRFTest is IVRFConsumer {
    error OnlyCoordinator();

    event RandomRequested(uint256 indexed requestId, address indexed requester);
    event RandomReceived(uint256 indexed requestId, uint256[3] numbers);

    IVRFCoordinator public coordinator;
    mapping(uint256 => address) public requestToRequester;

    modifier onlyCoordinator() {
        if (msg.sender != address(coordinator)) revert OnlyCoordinator();
        _;
    }

    constructor(address _coordinator) {
        coordinator = IVRFCoordinator(_coordinator);
    }

    function requestThreeNumbers() external returns (uint256) {
        uint256 requestId = coordinator.requestRandomNumbers(
            3,
            uint256(keccak256(abi.encode(msg.sender, block.timestamp, block.number)))
        );

        requestToRequester[requestId] = msg.sender;
        emit RandomRequested(requestId, msg.sender);

        return requestId;
    }

    function rawFulfillRandomNumbers(
        uint256 requestId,
        uint256[] memory randomNumbers
    ) external override onlyCoordinator {
        require(randomNumbers.length == 3, "Invalid random numbers");
        require(requestToRequester[requestId] != address(0), "Invalid request");

        uint256[3] memory result = [
            randomNumbers[0] % 10,
            randomNumbers[1] % 10,
            randomNumbers[2] % 10
        ];

        emit RandomReceived(requestId, result);
        delete requestToRequester[requestId];
    }
}
