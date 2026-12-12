// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {BeginnerChef} from "../src/BeginnerChef.sol";
import {MockETH} from "../src/mocks/MockETH.sol";
import {MockSOL} from "../src/mocks/MockSOL.sol";
import {MockBTC} from "../src/mocks/MockBTC.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockRWD} from "../src/mocks/MockRWD.sol";

/// @notice Deploys the reward token, four mock staking tokens and the chef; funds rewards; registers pools.
/// @dev Uses Anvil's well-known account #0 on chain 31337 and PRIVATE_KEY everywhere else.
contract Deploy is Script {
    // Well-known Anvil default account #0 — safe to hardcode, holds no real funds
    uint256 constant ANVIL_DEFAULT_KEY = 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80;

    uint256 constant REWARD_PER_SECOND = 0.2 ether;
    uint256 constant INITIAL_FUNDING = 4_000_000 ether;

    function run() external returns (BeginnerChef chef) {
        // Local Anvil (31337): always the well-known test key, even if contracts/.env holds a real one.
        // Any other chain: PRIVATE_KEY is required, so a public test key is never used on a real network.
        uint256 deployerPrivateKey = block.chainid == 31337 ? ANVIL_DEFAULT_KEY : vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPrivateKey);
        console.log("Deploying with address:", deployer);

        vm.startBroadcast(deployerPrivateKey);

        MockRWD rewardToken = new MockRWD("Reward Token", "RWD");
        MockETH mETH = new MockETH("mETH", "mETH");
        MockUSDC mUSDC = new MockUSDC("mUSDC", "mUSDC");
        MockBTC mBTC = new MockBTC("mBTC", "mBTC");
        MockSOL mSOL = new MockSOL("mSOL", "mSOL");

        // Emissions end exactly when the funding would run out: 4,000,000 / 0.2 = 20,000,000 s (~231 days).
        uint256 endTime = block.timestamp + INITIAL_FUNDING / REWARD_PER_SECOND;
        chef = new BeginnerChef(rewardToken, REWARD_PER_SECOND, endTime);

        // Fund through fund() (not a direct transfer) so the Funded event records it.
        rewardToken.mint(deployer, INITIAL_FUNDING);
        rewardToken.approve(address(chef), INITIAL_FUNDING);
        chef.fund(INITIAL_FUNDING);

        chef.add(100, mETH); // pid 0 — 40%
        chef.add(75, mUSDC); // pid 1 — 30%
        chef.add(50, mBTC); // pid 2 — 20%
        chef.add(25, mSOL); // pid 3 — 10%

        mETH.mint(deployer, 10_000 ether);
        mUSDC.mint(deployer, 10_000 ether);
        mBTC.mint(deployer, 10_000 ether);
        mSOL.mint(deployer, 10_000 ether);

        vm.stopBroadcast();

        console.log("--- Deployment Summary ---");
        console.log("BeginnerChef:", address(chef));
        console.log("Reward Token (RWD):", address(rewardToken));
        console.log("mETH  (pid 0, alloc 100):", address(mETH));
        console.log("mUSDC (pid 1, alloc 75):", address(mUSDC));
        console.log("mBTC  (pid 2, alloc 50):", address(mBTC));
        console.log("mSOL  (pid 3, alloc 25):", address(mSOL));
        console.log("Funded (RWD):", INITIAL_FUNDING / 1 ether);
        console.log("Emissions end at timestamp:", endTime);
    }
}
