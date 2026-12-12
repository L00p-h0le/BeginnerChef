// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {BeginnerChef} from "../src/BeginnerChef.sol";
import {MockRWD} from "../src/mocks/MockRWD.sol";
import {MockETH} from "../src/mocks/MockETH.sol";
import {MockUSDC} from "../src/mocks/MockUSDC.sol";
import {MockFeeOnTransfer} from "../src/mocks/MockFeeOnTransfer.sol";
import {MockMalicious} from "../src/mocks/MockMalicious.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract BeginnerChefTest is Test {
    BeginnerChef chef;
    MockRWD rewardToken;
    MockETH stakedToken1;
    MockUSDC stakedToken2;

    address alice = address(0x1);
    address bob = address(0x2);

    uint256 constant REWARD_PER_SECOND = 10 ether;
    uint256 constant DURATION = 365 days;
    uint256 endTime;

    function setUp() public {
        rewardToken = new MockRWD("Reward Token", "RWD");
        stakedToken1 = new MockETH("mETH", "mETH");
        stakedToken2 = new MockUSDC("mUSDC", "mUSDC");

        endTime = block.timestamp + DURATION;
        chef = new BeginnerChef(rewardToken, REWARD_PER_SECOND, endTime);

        rewardToken.mint(address(chef), 1_000_000_000 ether);

        _fundUser(alice);
        _fundUser(bob);
    }

    function _fundUser(address user) internal {
        stakedToken1.mint(user, 10_000 ether);
        stakedToken2.mint(user, 10_000 ether);
        vm.startPrank(user);
        stakedToken1.approve(address(chef), type(uint256).max);
        stakedToken2.approve(address(chef), type(uint256).max);
        vm.stopPrank();
    }

    function _staked(uint256 pid, address user) internal view returns (uint256 amount) {
        (amount,,,,,) = chef.userInfo(pid, user);
    }

    function _totalStaked(uint256 pid) internal view returns (uint256 total) {
        (,,,, total,) = chef.poolInfo(pid);
    }

    // =====================================================================
    // Core reward math
    // =====================================================================

    function test_SingleStaker_FullDuration() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);

        skip(100);
        assertEq(chef.pendingRewards(0, alice), 1000 ether);
    }

    function test_TwoStakers_ProportionalSplit() public {
        chef.add(100, stakedToken1);

        vm.prank(alice);
        chef.deposit(0, 100 ether); // t=0
        skip(10);
        vm.prank(bob);
        chef.deposit(0, 300 ether); // t=10
        skip(10);

        // 0-10: Alice alone → 100. 10-20: Alice 1/4 → 25, Bob 3/4 → 75.
        assertEq(chef.pendingRewards(0, alice), 125 ether);
        assertEq(chef.pendingRewards(0, bob), 75 ether);
    }

    function test_MultiPool_AllocPointSplit() public {
        chef.add(300, stakedToken1);
        chef.add(100, stakedToken2);

        vm.startPrank(alice);
        chef.deposit(0, 100 ether);
        chef.deposit(1, 100 ether);
        vm.stopPrank();

        skip(100);
        assertEq(chef.pendingRewards(0, alice), 750 ether);
        assertEq(chef.pendingRewards(1, alice), 250 ether);
    }

    function test_Set_MidStream_DoesNotRetroactivelyChangeRewards() public {
        chef.add(100, stakedToken1);
        chef.add(100, stakedToken2);

        vm.prank(alice);
        chef.deposit(0, 100 ether);

        skip(10); // pool 0 has 50% → 50
        assertEq(chef.pendingRewards(0, alice), 50 ether);

        chef.set(0, 300);
        assertEq(chef.pendingRewards(0, alice), 50 ether, "not retroactive");

        skip(10); // pool 0 has 75% → 75
        assertEq(chef.pendingRewards(0, alice), 125 ether);
    }

    function test_Deposit_ZeroTotalStaked_NoRewardsLost() public {
        chef.add(100, stakedToken1);
        skip(100); // nobody staked: nothing accrues to anyone

        vm.prank(alice);
        chef.deposit(0, 100 ether);
        assertEq(chef.pendingRewards(0, alice), 0);

        skip(10);
        assertEq(chef.pendingRewards(0, alice), 100 ether);
    }

    function test_Withdraw_RevertsIfAmountExceedsStake() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);

        vm.prank(alice);
        vm.expectRevert(BeginnerChef.WithdrawExceedsStake.selector);
        chef.withdraw(0, 101 ether);
    }

    function test_Withdraw_HarvestsPendingRewardsCorrectly() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);
        skip(10);

        uint256 balBefore = rewardToken.balanceOf(alice);
        vm.prank(alice);
        chef.withdraw(0, 50 ether);

        assertEq(rewardToken.balanceOf(alice) - balBefore, 100 ether);
        assertEq(_staked(0, alice), 50 ether);
        assertEq(_totalStaked(0), 50 ether);
    }

    function test_EmergencyWithdraw_ForfeitsRewards() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);
        skip(10);
        assertGt(chef.pendingRewards(0, alice), 0);

        uint256 stakedBalBefore = stakedToken1.balanceOf(alice);
        vm.prank(alice);
        chef.emergencyWithdraw(0);

        assertEq(rewardToken.balanceOf(alice), 0, "no rewards");
        assertEq(stakedToken1.balanceOf(alice) - stakedBalBefore, 100 ether, "principal back");
        (uint256 staked, uint256 debt, uint256 unpaid,,,) = chef.userInfo(0, alice);
        assertEq(staked + debt + unpaid, 0);
        assertEq(_totalStaked(0), 0);
    }

    function test_PendingRewards_ZeroWhenNoStake() public {
        chef.add(100, stakedToken1);
        assertEq(chef.pendingRewards(0, bob), 0);
    }

    // =====================================================================
    // v2: harvest, pool validation, admin events
    // =====================================================================

    function test_Harvest_PaysWithoutChangingStake() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);
        skip(10);

        vm.expectEmit(true, true, false, true, address(chef));
        emit BeginnerChef.Harvest(alice, 0, 100 ether, 0);
        vm.prank(alice);
        chef.harvest(0);

        assertEq(rewardToken.balanceOf(alice), 100 ether);
        assertEq(_staked(0, alice), 100 ether);
        assertEq(chef.pendingRewards(0, alice), 0);
    }

    function test_InvalidPool_RevertsEverywhere() public {
        vm.expectRevert(BeginnerChef.InvalidPool.selector);
        chef.set(0, 100);
        vm.expectRevert(BeginnerChef.InvalidPool.selector);
        chef.deposit(0, 1);
        vm.expectRevert(BeginnerChef.InvalidPool.selector);
        chef.withdraw(0, 0);
        vm.expectRevert(BeginnerChef.InvalidPool.selector);
        chef.harvest(0);
        vm.expectRevert(BeginnerChef.InvalidPool.selector);
        chef.pendingRewards(0, alice);
    }

    function test_Add_RevertsOnDuplicateToken() public {
        chef.add(100, stakedToken1);
        vm.expectRevert(BeginnerChef.PoolAlreadyExists.selector);
        chef.add(50, stakedToken1);
    }

    function test_Add_RevertsOnRewardToken() public {
        vm.expectRevert(BeginnerChef.RewardTokenNotStakeable.selector);
        chef.add(100, rewardToken);
    }

    function test_Add_RevertsOnZeroAddress() public {
        vm.expectRevert(BeginnerChef.ZeroAddress.selector);
        chef.add(100, IERC20(address(0)));
    }

    function test_Admin_OnlyOwner() public {
        vm.startPrank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        chef.add(100, stakedToken1);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        chef.setRewardPerSecond(1);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        chef.setEndTime(block.timestamp + 1);
        vm.stopPrank();
    }

    function test_Admin_EmitsEvents() public {
        vm.expectEmit(true, true, false, true, address(chef));
        emit BeginnerChef.PoolAdded(0, stakedToken1, 100);
        chef.add(100, stakedToken1);

        vm.expectEmit(true, false, false, true, address(chef));
        emit BeginnerChef.PoolSet(0, 100, 40);
        chef.set(0, 40);

        vm.expectEmit(false, false, false, true, address(chef));
        emit BeginnerChef.RewardPerSecondUpdated(REWARD_PER_SECOND, 1 ether);
        chef.setRewardPerSecond(1 ether);
    }

    function test_Ownership_IsTwoStep() public {
        chef.transferOwnership(alice);
        assertEq(chef.owner(), address(this), "owner unchanged until accepted");
        assertEq(chef.pendingOwner(), alice);

        vm.prank(alice);
        chef.acceptOwnership();
        assertEq(chef.owner(), alice);
    }

    // =====================================================================
    // v2: emission schedule
    // =====================================================================

    function test_Constructor_RevertsOnPastEndTime() public {
        vm.expectRevert(BeginnerChef.InvalidEndTime.selector);
        new BeginnerChef(rewardToken, REWARD_PER_SECOND, block.timestamp);
    }

    function test_EndTime_StopsAccrual() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);

        vm.warp(endTime + 30 days);
        assertEq(chef.pendingRewards(0, alice), DURATION * REWARD_PER_SECOND, "capped at endTime");
    }

    /// Extending emissions after they ended must not pay for the gap in which they were off.
    function test_SetEndTime_ExtensionDoesNotPayTheGap() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);
        uint256 start = block.timestamp;

        vm.warp(endTime + 100); // emissions have been off for 100 s
        chef.setEndTime(block.timestamp + 1000);
        skip(50);

        uint256 expected = (endTime - start) * REWARD_PER_SECOND + 50 * REWARD_PER_SECOND;
        assertEq(chef.pendingRewards(0, alice), expected);
    }

    function test_SetEndTime_RevertsInPast() public {
        vm.expectRevert(BeginnerChef.InvalidEndTime.selector);
        chef.setEndTime(block.timestamp);
    }

    function test_SetRewardPerSecond_NotRetroactive() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);

        skip(10); // 10 s × 10 = 100
        chef.setRewardPerSecond(1 ether);
        skip(10); // 10 s × 1 = 10
        assertEq(chef.pendingRewards(0, alice), 110 ether);
    }

    function test_Fund_PullsTokensAndEmits() public {
        rewardToken.mint(bob, 500 ether);
        uint256 before = rewardToken.balanceOf(address(chef));

        vm.startPrank(bob);
        rewardToken.approve(address(chef), 500 ether);
        vm.expectEmit(true, false, false, true, address(chef));
        emit BeginnerChef.Funded(bob, 500 ether);
        chef.fund(500 ether);
        vm.stopPrank();

        assertEq(rewardToken.balanceOf(address(chef)) - before, 500 ether);
    }

    // =====================================================================
    // v2: EIP-2612 permit deposits
    // =====================================================================

    bytes32 constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function _signPermit(uint256 pk, address owner, uint256 value, uint256 deadline)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        bytes32 structHash = keccak256(
            abi.encode(PERMIT_TYPEHASH, owner, address(chef), value, stakedToken1.nonces(owner), deadline)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", stakedToken1.DOMAIN_SEPARATOR(), structHash));
        (v, r, s) = vm.sign(pk, digest);
    }

    function test_DepositWithPermit_NoApproveNeeded() public {
        (address carol, uint256 pk) = makeAddrAndKey("carol");
        stakedToken1.mint(carol, 100 ether);
        chef.add(100, stakedToken1);

        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(pk, carol, 100 ether, deadline);

        assertEq(stakedToken1.allowance(carol, address(chef)), 0);
        vm.prank(carol);
        chef.depositWithPermit(0, 100 ether, deadline, v, r, s);
        assertEq(_staked(0, carol), 100 ether);
    }

    /// An attacker copies the signature from the mempool and submits permit() first.
    /// Without try/catch our permit() call would revert (nonce used) and grief the deposit.
    function test_DepositWithPermit_SurvivesFrontRun() public {
        (address carol, uint256 pk) = makeAddrAndKey("carol");
        stakedToken1.mint(carol, 100 ether);
        chef.add(100, stakedToken1);

        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(pk, carol, 100 ether, deadline);

        vm.prank(bob); // front-runner
        stakedToken1.permit(carol, address(chef), 100 ether, deadline, v, r, s);

        vm.prank(carol);
        chef.depositWithPermit(0, 100 ether, deadline, v, r, s);
        assertEq(_staked(0, carol), 100 ether);
    }

    function test_DepositWithPermit_RevertsOnBadSignature() public {
        (address carol,) = makeAddrAndKey("carol");
        (, uint256 wrongKey) = makeAddrAndKey("mallory");
        stakedToken1.mint(carol, 100 ether);
        chef.add(100, stakedToken1);

        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(wrongKey, carol, 100 ether, deadline);

        vm.prank(carol);
        vm.expectRevert(BeginnerChef.PermitFailed.selector);
        chef.depositWithPermit(0, 100 ether, deadline, v, r, s);
    }

    // =====================================================================
    // Fuzz
    // =====================================================================

    function testFuzz_Deposit_Withdraw_ReturnsExactAmount(uint256 amount) public {
        amount = bound(amount, 1, 10_000 ether);
        chef.add(100, stakedToken1);

        uint256 balBefore = stakedToken1.balanceOf(alice);
        vm.startPrank(alice);
        chef.deposit(0, amount);
        chef.withdraw(0, amount);
        vm.stopPrank();

        assertEq(stakedToken1.balanceOf(alice), balBefore);
        assertEq(rewardToken.balanceOf(alice), 0);
    }

    function testFuzz_PendingRewards_NeverExceedsEmitted(uint256 amount, uint256 timeElapsed) public {
        amount = bound(amount, 1, 10_000 ether);
        timeElapsed = bound(timeElapsed, 1, 1000 days); // also crosses endTime

        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, amount);
        skip(timeElapsed);

        uint256 activeTime = timeElapsed < DURATION ? timeElapsed : DURATION;
        assertLe(chef.pendingRewards(0, alice), activeTime * REWARD_PER_SECOND);
    }

    function testFuzz_MultiPool_AllocSplit_HoldsForAnyRatio(
        uint256 allocA,
        uint256 allocB,
        uint256 stakeAmount,
        uint256 timeElapsed
    ) public {
        allocA = bound(allocA, 1, 10000);
        allocB = bound(allocB, 1, 10000);
        stakeAmount = bound(stakeAmount, 1, 10_000 ether);
        timeElapsed = bound(timeElapsed, 1, 300 days);

        chef.add(allocA, stakedToken1);
        chef.add(allocB, stakedToken2);
        vm.startPrank(alice);
        chef.deposit(0, stakeAmount);
        chef.deposit(1, stakeAmount);
        vm.stopPrank();
        skip(timeElapsed);

        uint256 left = chef.pendingRewards(0, alice) * allocB;
        uint256 right = chef.pendingRewards(1, alice) * allocA;
        assertApproxEqRel(left, right, 1e14); // 0.01%
    }

    // =====================================================================
    // Security
    // =====================================================================

    function test_Reentrancy_BlocksMaliciousToken() public {
        MockMalicious maliciousToken = new MockMalicious("Malicious", "MAL");
        chef.add(100, maliciousToken);

        maliciousToken.mint(alice, 1000 ether);
        vm.prank(alice);
        maliciousToken.approve(address(chef), type(uint256).max);
        maliciousToken.setChef(address(chef), 0, true); // re-enter deposit() from transferFrom

        vm.prank(alice);
        vm.expectRevert(); // ReentrancyGuardReentrantCall
        chef.deposit(0, 100 ether);
    }

    /// v1: crediting `amount` instead of what arrived let Alice withdraw Bob's tokens.
    /// v2: deposits credit the measured balance increase, so every user can always exit.
    function test_FeeOnTransfer_CreditsActualReceived() public {
        MockFeeOnTransfer fot = new MockFeeOnTransfer("FOT", "FOT"); // burns 10% on every transfer
        chef.add(100, fot);
        fot.mint(alice, 100 ether);
        fot.mint(bob, 100 ether);
        vm.prank(alice);
        fot.approve(address(chef), type(uint256).max);
        vm.prank(bob);
        fot.approve(address(chef), type(uint256).max);

        vm.prank(alice);
        chef.deposit(0, 100 ether);
        vm.prank(bob);
        chef.deposit(0, 100 ether);

        assertEq(_staked(0, alice), 90 ether, "credited what arrived");
        assertEq(_staked(0, bob), 90 ether);
        assertEq(_totalStaked(0), fot.balanceOf(address(chef)), "books match balance");

        vm.prank(alice);
        chef.withdraw(0, 90 ether);
        vm.prank(bob);
        chef.withdraw(0, 90 ether); // reverted in v1
        assertEq(fot.balanceOf(address(chef)), 0);
    }

    /// v1: a direct transfer inflated balanceOf (the reward denominator) and cut Bob's rewards 10x.
    /// v2: the denominator is totalStaked, which only deposit/withdraw change.
    function test_DonationAttack_NoLongerDilutes() public {
        chef.add(100, stakedToken1);
        vm.prank(bob);
        chef.deposit(0, 100 ether);

        vm.prank(alice);
        stakedToken1.transfer(address(chef), 900 ether); // donation

        skip(10);
        assertEq(chef.pendingRewards(0, bob), 100 ether, "full rewards despite donation");
        assertEq(_totalStaked(0), 100 ether);
    }

    function test_RoundingPrecisionDust() public {
        chef.add(100, stakedToken1);
        stakedToken1.mint(bob, 10_000_000 ether);
        vm.prank(bob);
        chef.deposit(0, 10_000_000 ether);
        vm.prank(alice);
        chef.deposit(0, 1); // 1 wei

        skip(10);
        assertEq(chef.pendingRewards(0, alice), 0, "rounds down safely, no revert");
    }

    /// With 1e12 precision (v1), a pool of 1e9 tokens updated every second at 1e12 wei/s gets
    /// accRewardPerShare += 1e12 * 1e12 / 1e27 = 0: the WHOLE reward is lost, not just dust.
    /// With 1e18 the increment is 1000 and the rewards survive.
    function test_Precision_LargePoolSmallRewardStillAccrues() public {
        BeginnerChef slowChef = new BeginnerChef(rewardToken, 1e12, endTime);
        rewardToken.mint(address(slowChef), 1 ether);
        slowChef.add(100, stakedToken1);

        stakedToken1.mint(alice, 1_000_000_000 ether);
        vm.startPrank(alice);
        stakedToken1.approve(address(slowChef), type(uint256).max);
        slowChef.deposit(0, 1_000_000_000 ether);
        vm.stopPrank();

        for (uint256 i = 0; i < 10; i++) {
            skip(1);
            slowChef.updatePool(0);
        }
        assertEq(slowChef.pendingRewards(0, alice), 10 * 1e12);
    }

    // =====================================================================
    // Regression: zero total allocation & reward shortfall (Step 1 fixes)
    // =====================================================================

    function test_ZeroTotalAlloc_DoesNotBrickPool() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether);

        skip(10);
        chef.set(0, 0);
        assertEq(chef.totalAllocPoint(), 0);

        skip(10);
        assertEq(chef.pendingRewards(0, alice), 100 ether);

        vm.prank(bob);
        chef.deposit(0, 50 ether);

        vm.prank(alice);
        chef.withdraw(0, 100 ether);
        assertEq(rewardToken.balanceOf(alice), 100 ether);
    }

    function test_Underfunded_PaysPartialThenRemainderAfterRefund() public {
        BeginnerChef poorChef = new BeginnerChef(rewardToken, REWARD_PER_SECOND, endTime);
        rewardToken.mint(address(poorChef), 50 ether);
        poorChef.add(100, stakedToken1);

        vm.startPrank(alice);
        stakedToken1.approve(address(poorChef), type(uint256).max);
        poorChef.deposit(0, 100 ether);
        vm.stopPrank();

        skip(10); // 100 owed, 50 available

        uint256 stakeBefore = stakedToken1.balanceOf(alice);
        vm.prank(alice);
        poorChef.withdraw(0, 100 ether);

        assertEq(stakedToken1.balanceOf(alice) - stakeBefore, 100 ether, "principal returned");
        assertEq(rewardToken.balanceOf(alice), 50 ether, "paid what was available");
        (,, uint256 unpaid,,,) = poorChef.userInfo(0, alice);
        assertEq(unpaid, 50 ether, "shortfall recorded");
        assertEq(poorChef.pendingRewards(0, alice), 50 ether);

        rewardToken.mint(address(poorChef), 1_000 ether);
        vm.prank(alice);
        poorChef.harvest(0);

        assertEq(rewardToken.balanceOf(alice), 100 ether, "remainder paid after refund");
        (,, unpaid,,,) = poorChef.userInfo(0, alice);
        assertEq(unpaid, 0);
    }

    function test_EmergencyWithdraw_ClearsUnpaidRewards() public {
        BeginnerChef poorChef = new BeginnerChef(rewardToken, REWARD_PER_SECOND, endTime);
        poorChef.add(100, stakedToken1); // 0 rewards funded

        vm.startPrank(alice);
        stakedToken1.approve(address(poorChef), type(uint256).max);
        poorChef.deposit(0, 100 ether);
        skip(10);
        poorChef.harvest(0); // nothing available → 100 recorded as unpaid
        vm.stopPrank();

        (,, uint256 unpaid,,,) = poorChef.userInfo(0, alice);
        assertEq(unpaid, 100 ether);

        vm.prank(alice);
        poorChef.emergencyWithdraw(0);
        (,, unpaid,,,) = poorChef.userInfo(0, alice);
        assertEq(unpaid, 0);
        assertEq(poorChef.pendingRewards(0, alice), 0);
    }

    // =====================================================================
    // Lock / boost (v2.1)
    // =====================================================================

    function _lock(uint256 pid, address user) internal view returns (uint256 shares, uint256 tier, uint256 lockEnd) {
        (,,, shares, tier, lockEnd) = chef.userInfo(pid, user);
    }

    function test_LockTiers_View() public view {
        (uint256[3] memory durations, uint256[3] memory boosts) = chef.lockTiers();
        assertEq(durations[0], 0);
        assertEq(durations[1], 30 days);
        assertEq(durations[2], 90 days);
        assertEq(boosts[0], 10_000);
        assertEq(boosts[1], 12_500);
        assertEq(boosts[2], 15_000);
    }

    function test_Lock_BoostedShareOfRewards() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.deposit(0, 100 ether); // 100 shares
        vm.prank(bob);
        chef.depositLocked(0, 100 ether, 2); // 150 shares

        skip(100); // 1000 RWD emitted: split 100:150
        assertEq(chef.pendingRewards(0, alice), 400 ether);
        assertEq(chef.pendingRewards(0, bob), 600 ether);
        assertEq(_totalStaked(0), 200 ether, "principal unaffected by boost");
    }

    function test_Lock_WithdrawRevertsWhileLocked_HarvestStillWorks() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.depositLocked(0, 100 ether, 1);
        (,, uint256 lockEnd) = _lock(0, alice);
        assertEq(lockEnd, block.timestamp + 30 days);

        skip(10);
        vm.expectRevert(abi.encodeWithSelector(BeginnerChef.StillLocked.selector, lockEnd));
        vm.prank(alice);
        chef.withdraw(0, 1);

        vm.prank(alice);
        chef.withdraw(0, 0); // amount 0 = harvest, allowed
        assertEq(rewardToken.balanceOf(alice), 100 ether);
    }

    function test_Lock_WithdrawAfterExpiry_DropsBoost() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.depositLocked(0, 100 ether, 1);
        skip(30 days);

        vm.prank(alice);
        chef.withdraw(0, 40 ether);
        (uint256 shares, uint256 tier,) = _lock(0, alice);
        assertEq(shares, 60 ether, "back to 1.0x");
        assertEq(tier, 0);
        assertEq(_staked(0, alice), 60 ether);
    }

    function test_Lock_CannotDowngradeWhileLocked() public {
        chef.add(100, stakedToken1);
        vm.startPrank(alice);
        chef.depositLocked(0, 100 ether, 2);
        vm.expectRevert(BeginnerChef.LockDowngrade.selector);
        chef.depositLocked(0, 0, 1);
        vm.expectRevert(BeginnerChef.LockDowngrade.selector);
        chef.depositLocked(0, 0, 0);

        skip(90 days); // expired: any tier is fine again
        chef.depositLocked(0, 0, 1);
        vm.stopPrank();
        (, uint256 tier,) = _lock(0, alice);
        assertEq(tier, 1);
    }

    function test_Lock_UpgradeAndRelockRestartTheClock() public {
        chef.add(100, stakedToken1);
        vm.startPrank(alice);
        chef.depositLocked(0, 100 ether, 1);
        skip(20 days);
        chef.depositLocked(0, 0, 2); // upgrade: full 90 days from now
        vm.stopPrank();

        (uint256 shares, uint256 tier, uint256 lockEnd) = _lock(0, alice);
        assertEq(tier, 2);
        assertEq(shares, 150 ether);
        assertEq(lockEnd, block.timestamp + 90 days);
    }

    /// Without this, a user could lock 1 wei for 90 days and top up a fortune right before expiry.
    function test_Lock_TopUpWhileLockedRestartsLock() public {
        chef.add(100, stakedToken1);
        vm.startPrank(alice);
        chef.depositLocked(0, 1, 2);
        skip(89 days);
        chef.deposit(0, 1_000 ether);
        vm.stopPrank();

        (uint256 shares,, uint256 lockEnd) = _lock(0, alice);
        assertEq(lockEnd, block.timestamp + 90 days, "top-up locked for the full term");
        assertEq(shares, (uint256(1_000 ether + 1) * 15_000) / 10_000);
    }

    function test_Lock_InvalidTierReverts() public {
        chef.add(100, stakedToken1);
        vm.expectRevert(BeginnerChef.InvalidLockTier.selector);
        vm.prank(alice);
        chef.depositLocked(0, 100 ether, 3);
    }

    function test_Kick_DropsExpiredBoost_KeepsEarnedRewards() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.depositLocked(0, 100 ether, 1); // 125 shares
        vm.prank(bob);
        chef.deposit(0, 100 ether); // 100 shares

        // Not expired yet: kick is a no-op.
        skip(1 days);
        chef.kick(0, alice);
        (uint256 shares,,) = _lock(0, alice);
        assertEq(shares, 125 ether);

        skip(30 days); // expired, but alice hasn't touched the pool: still boosted
        uint256 pendingBefore = chef.pendingRewards(0, alice);

        vm.prank(bob);
        chef.kick(0, alice);
        (shares,,) = _lock(0, alice);
        assertEq(shares, 100 ether, "boost removed");
        assertEq(chef.pendingRewards(0, alice), pendingBefore, "earned rewards kept");
        assertEq(rewardToken.balanceOf(alice), 0, "kick pays nothing out");
        assertEq(rewardToken.balanceOf(bob), 0, "kicker gets nothing");

        uint256 bobBefore = chef.pendingRewards(0, bob);
        skip(100); // 1000 RWD, now split 50/50
        assertApproxEqAbs(chef.pendingRewards(0, alice) - pendingBefore, 500 ether, 1);
        assertApproxEqAbs(chef.pendingRewards(0, bob) - bobBefore, 500 ether, 1);
    }

    function test_EmergencyWithdraw_WorksWhileLocked() public {
        chef.add(100, stakedToken1);
        vm.prank(alice);
        chef.depositLocked(0, 100 ether, 2);
        skip(1 days);

        uint256 before = stakedToken1.balanceOf(alice);
        vm.prank(alice);
        chef.emergencyWithdraw(0);

        assertEq(stakedToken1.balanceOf(alice) - before, 100 ether);
        (uint256 shares, uint256 tier, uint256 lockEnd) = _lock(0, alice);
        assertEq(shares + tier + lockEnd, 0, "lock cleared");
        (,,,,, uint256 totalShares) = chef.poolInfo(0);
        assertEq(totalShares, 0);
        assertEq(rewardToken.balanceOf(alice), 0, "rewards forfeited");
    }

    /// Whatever the mix of tiers, the pool's emission is split by shares and nothing extra is created.
    function testFuzz_Lock_SplitNeverExceedsEmission(uint256 a, uint256 b, uint8 tierA, uint8 tierB, uint32 dt) public {
        a = bound(a, 1 ether, 10_000 ether);
        b = bound(b, 1 ether, 10_000 ether);
        uint256 elapsed = bound(dt, 1, 30 days);
        chef.add(100, stakedToken1);

        vm.prank(alice);
        chef.depositLocked(0, a, tierA % 3);
        vm.prank(bob);
        chef.depositLocked(0, b, tierB % 3);
        skip(elapsed);

        uint256 total = chef.pendingRewards(0, alice) + chef.pendingRewards(0, bob);
        uint256 emitted = elapsed * REWARD_PER_SECOND;
        assertLe(total, emitted);
        // Flooring accrued * 1e18 / totalShares loses < totalShares / 1e18 wei, plus 1 per user.
        (,,,,, uint256 totalShares) = chef.poolInfo(0);
        assertApproxEqAbs(total, emitted, totalShares / 1e18 + 2, "rounding dust only");
    }

    function test_Constructor_RevertsOnZeroRewardToken() public {
        vm.expectRevert(BeginnerChef.ZeroAddress.selector);
        new BeginnerChef(IERC20(address(0)), REWARD_PER_SECOND, endTime);
    }

    function test_PublicViewsAndMassUpdate() public {
        assertEq(chef.poolLength(), 0);
        chef.add(100, stakedToken1);
        chef.add(100, stakedToken2);
        assertEq(chef.poolLength(), 2);

        (uint256 duration, uint256 boost) = chef.lockTier(1);
        assertEq(duration, 30 days);
        assertEq(boost, 12_500);
        vm.expectRevert(BeginnerChef.InvalidLockTier.selector);
        chef.lockTier(3);

        vm.prank(alice);
        chef.deposit(0, 100 ether);
        skip(10);
        chef.massUpdatePools(); // anyone may call it
        (,, uint256 lastRewardTime, uint256 acc,,) = chef.poolInfo(0);
        assertEq(lastRewardTime, block.timestamp);
        assertEq(acc, (50 ether * 1e18) / 100 ether); // 10 s × 10 RWD/s × 50% split / 100 shares
    }
}
