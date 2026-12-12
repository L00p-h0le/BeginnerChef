// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {BeginnerChef} from "../../src/BeginnerChef.sol";
import {MockRWD} from "../../src/mocks/MockRWD.sol";
import {MockETH} from "../../src/mocks/MockETH.sol";
import {MockUSDC} from "../../src/mocks/MockUSDC.sol";
import {MockBTC} from "../../src/mocks/MockBTC.sol";
import {MockSOL} from "../../src/mocks/MockSOL.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IMintable is IERC20 {
    function mint(address to, uint256 amount) external;
}

/// @notice Drives random sequences of user and admin actions against the chef while keeping
///         "ghost" bookkeeping (what SHOULD be true) that the invariants compare with on-chain state.
/// @dev Checks that need a before/after snapshot (accumulator monotonicity, allocation split) are
///      evaluated inside the handler and recorded as violation counters, because an assert inside a
///      handler would only count as a revert, not a failure.
contract Handler is Test {
    BeginnerChef public chef;
    MockRWD public rewardToken;
    IMintable[] public tokens;
    address[] public users;
    uint256 public poolCount;

    // ---- ghost variables ----
    uint256 public totalPaidOut; // reward tokens that actually reached users
    uint256 public totalFunded; // reward tokens ever given to the chef
    uint256 public maxEmittable; // Σ rewardPerSecond × active seconds: an upper bound on rewards owed
    uint256 public accDecreases; // times any accRewardPerShare went down (must stay 0)
    uint256 public allocationChecks;
    uint256 public allocationViolations; // pool got a share different from allocPoint/totalAllocPoint
    mapping(uint256 => uint256) public lastAcc;

    constructor(BeginnerChef _chef, MockRWD _rewardToken, IMintable[] memory _tokens, uint256 initialFunding) {
        chef = _chef;
        rewardToken = _rewardToken;
        tokens = _tokens;
        totalFunded = initialFunding;

        users.push(address(0x1));
        users.push(address(0x2));
        users.push(address(0x3));

        for (uint256 i = 0; i < users.length; i++) {
            for (uint256 t = 0; t < tokens.length; t++) {
                tokens[t].mint(users[i], 1_000_000 ether);
                vm.prank(users[i]);
                tokens[t].approve(address(chef), type(uint256).max);
            }
        }
    }

    // Checks after every action that no accumulator ever went backwards.
    modifier checkAcc() {
        _;
        for (uint256 i = 0; i < poolCount; i++) {
            (,,, uint256 acc,,) = chef.poolInfo(i);
            if (acc < lastAcc[i]) accDecreases++;
            lastAcc[i] = acc;
        }
    }

    function _user(uint256 seed) internal view returns (address) {
        return users[seed % users.length];
    }

    /// Records how many reward tokens `user` received since `before`.
    function _trackPaid(address user, uint256 before) internal {
        totalPaidOut += rewardToken.balanceOf(user) - before;
    }

    // ---------------- admin actions ----------------

    function addPool(uint256 allocPoint) public checkAcc {
        if (poolCount >= tokens.length) return; // one pool per token (v2 enforces uniqueness)
        chef.add(bound(allocPoint, 1, 10_000), tokens[poolCount]);
        poolCount++;
    }

    function setPool(uint256 pid, uint256 allocPoint) public checkAcc {
        if (poolCount == 0) return;
        chef.set(pid % poolCount, bound(allocPoint, 0, 10_000)); // 0 allowed: exercises the zero-total guard
    }

    function setRewardPerSecond(uint256 rate) public checkAcc {
        chef.setRewardPerSecond(bound(rate, 0, 20 ether));
    }

    function setEndTime(uint256 delta) public checkAcc {
        chef.setEndTime(block.timestamp + bound(delta, 1, 30 days));
    }

    function fund(uint256 amount) public checkAcc {
        amount = bound(amount, 0, 1_000_000 ether);
        rewardToken.mint(address(this), amount);
        rewardToken.approve(address(chef), amount);
        chef.fund(amount);
        totalFunded += amount;
    }

    // ---------------- user actions ----------------

    function deposit(uint256 userSeed, uint256 pid, uint256 amount) public checkAcc {
        if (poolCount == 0) return;
        pid = pid % poolCount;
        address user = _user(userSeed);
        (IERC20 token,,,,,) = chef.poolInfo(pid);
        amount = bound(amount, 0, token.balanceOf(user));

        uint256 before = rewardToken.balanceOf(user);
        vm.prank(user);
        chef.deposit(pid, amount);
        _trackPaid(user, before);
    }

    function withdraw(uint256 userSeed, uint256 pid, uint256 amount) public checkAcc {
        if (poolCount == 0) return;
        pid = pid % poolCount;
        address user = _user(userSeed);
        (uint256 staked,,,,, uint256 lockEnd) = chef.userInfo(pid, user);
        // While locked only a harvest (amount 0) is allowed; the revert itself is unit-tested.
        amount = block.timestamp < lockEnd ? 0 : bound(amount, 0, staked);

        uint256 before = rewardToken.balanceOf(user);
        vm.prank(user);
        chef.withdraw(pid, amount);
        _trackPaid(user, before);
    }

    function depositLocked(uint256 userSeed, uint256 pid, uint256 amount, uint256 tier) public checkAcc {
        if (poolCount == 0) return;
        pid = pid % poolCount;
        address user = _user(userSeed);
        (IERC20 token,,,,,) = chef.poolInfo(pid);
        amount = bound(amount, 0, token.balanceOf(user));
        tier = bound(tier, 0, 2);
        (,,,, uint256 currentTier, uint256 lockEnd) = chef.userInfo(pid, user);
        if (block.timestamp < lockEnd && tier < currentTier) tier = currentTier; // downgrades revert

        uint256 before = rewardToken.balanceOf(user);
        vm.prank(user);
        chef.depositLocked(pid, amount, tier);
        _trackPaid(user, before);
    }

    /// Anyone may kick; it never pays out, it only moves rewards into unpaidRewards.
    function kick(uint256 callerSeed, uint256 userSeed, uint256 pid) public checkAcc {
        if (poolCount == 0) return;
        vm.prank(_user(callerSeed));
        chef.kick(pid % poolCount, _user(userSeed));
    }

    function harvest(uint256 userSeed, uint256 pid) public checkAcc {
        if (poolCount == 0) return;
        pid = pid % poolCount;
        address user = _user(userSeed);

        uint256 before = rewardToken.balanceOf(user);
        vm.prank(user);
        chef.harvest(pid);
        _trackPaid(user, before);
    }

    function emergencyWithdraw(uint256 userSeed, uint256 pid) public checkAcc {
        if (poolCount == 0) return;
        vm.prank(_user(userSeed));
        chef.emergencyWithdraw(pid % poolCount);
    }

    /// Direct transfer to the chef, bypassing deposit(). Must not change anyone's rewards.
    function donate(uint256 userSeed, uint256 pid, uint256 amount) public checkAcc {
        if (poolCount == 0) return;
        address user = _user(userSeed);
        (IERC20 token,,,,,) = chef.poolInfo(pid % poolCount);
        amount = bound(amount, 0, token.balanceOf(user));
        vm.prank(user);
        token.transfer(address(chef), amount);
    }

    // ---------------- time ----------------

    /// Advance time with no other state change, then check each pool received exactly its
    /// allocPoint share of what was emitted in that window.
    function warp(uint256 dt) public checkAcc {
        dt = bound(dt, 1, 7 days);
        chef.massUpdatePools(); // sync every pool's clock to "now"

        uint256 n = poolCount;
        uint256[] memory acc0 = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            (,,, acc0[i],,) = chef.poolInfo(i);
        }
        uint256 rate = chef.rewardPerSecond();
        uint256 end = chef.endTime();
        uint256 totalAlloc = chef.totalAllocPoint();

        uint256 t0 = block.timestamp;
        vm.warp(t0 + dt);
        uint256 t1 = block.timestamp;

        // Seconds in [t0, t1] during which emissions were on.
        uint256 e0 = t0 < end ? t0 : end;
        uint256 e1 = t1 < end ? t1 : end;
        uint256 active = e1 - e0;
        maxEmittable += active * rate;

        chef.massUpdatePools();
        if (totalAlloc == 0) return;
        for (uint256 i = 0; i < n; i++) {
            _checkAllocation(i, acc0[i], active * rate, totalAlloc);
        }
    }

    /// Pool `pid` should have gained exactly emitted × allocPoint / totalAllocPoint since `acc0`.
    function _checkAllocation(uint256 pid, uint256 acc0, uint256 emitted, uint256 totalAlloc) internal {
        (, uint256 alloc,, uint256 acc1,, uint256 totalShares) = chef.poolInfo(pid);
        if (totalShares == 0) return;

        uint256 precision = chef.ACC_PRECISION();
        uint256 expected = (emitted * alloc) / totalAlloc;
        uint256 actual = ((acc1 - acc0) * totalShares) / precision;
        // Two floor divisions lose at most totalShares / ACC_PRECISION + 1 wei.
        uint256 tolerance = totalShares / precision + 1;
        uint256 diff = expected > actual ? expected - actual : actual - expected;

        allocationChecks++;
        if (diff > tolerance) allocationViolations++;
    }

    function getUsers() external view returns (address[] memory) {
        return users;
    }
}

contract BeginnerChefInvariantTest is StdInvariant, Test {
    BeginnerChef chef;
    MockRWD rewardToken;
    Handler handler;
    IMintable[] tokens;

    uint256 constant INITIAL_FUNDING = 10_000_000 ether;

    function setUp() public {
        rewardToken = new MockRWD("Reward Token", "RWD");
        tokens.push(IMintable(address(new MockETH("mETH", "mETH"))));
        tokens.push(IMintable(address(new MockUSDC("mUSDC", "mUSDC"))));
        tokens.push(IMintable(address(new MockBTC("mBTC", "mBTC"))));
        tokens.push(IMintable(address(new MockSOL("mSOL", "mSOL"))));

        chef = new BeginnerChef(rewardToken, 10 ether, block.timestamp + 30 days);
        rewardToken.mint(address(chef), INITIAL_FUNDING);

        handler = new Handler(chef, rewardToken, tokens, INITIAL_FUNDING);
        chef.transferOwnership(address(handler)); // Ownable2Step: pending until accepted
        vm.prank(address(handler));
        chef.acceptOwnership();

        bytes4[] memory selectors = new bytes4[](14);
        selectors[0] = handler.addPool.selector;
        selectors[1] = handler.setPool.selector;
        selectors[2] = handler.setRewardPerSecond.selector;
        selectors[3] = handler.setEndTime.selector;
        selectors[4] = handler.fund.selector;
        selectors[5] = handler.deposit.selector;
        selectors[6] = handler.withdraw.selector;
        selectors[7] = handler.harvest.selector;
        selectors[8] = handler.emergencyWithdraw.selector;
        selectors[9] = handler.donate.selector;
        selectors[10] = handler.warp.selector;
        selectors[11] = handler.warp.selector; // listed twice: time should pass often
        selectors[12] = handler.depositLocked.selector;
        selectors[13] = handler.kick.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: selectors}));
        targetContract(address(handler));
    }

    /// 1. Solvency of promises: everything paid plus everything still owed never exceeds what the
    ///    emission schedule could have produced. (Rounding only ever rounds down.)
    function invariant_OwedPlusPaidNeverExceedsEmitted() public view {
        uint256 owed;
        address[] memory users = handler.getUsers();
        for (uint256 p = 0; p < handler.poolCount(); p++) {
            for (uint256 u = 0; u < users.length; u++) {
                owed += chef.pendingRewards(p, users[u]);
            }
        }
        assertLe(owed + handler.totalPaidOut(), handler.maxEmittable());
    }

    /// 2. The contract never pays out more reward tokens than it was given.
    function invariant_PaidNeverExceedsFunded() public view {
        assertLe(handler.totalPaidOut(), handler.totalFunded());
    }

    /// 3. accRewardPerShare never decreases, for any pool, after any action.
    function invariant_AccumulatorMonotonic() public view {
        assertEq(handler.accDecreases(), 0);
    }

    /// 4. Over any window with no state change, each pool earns allocPoint / totalAllocPoint of emissions.
    ///    (v1's version of this check never ran: it compared a window of length zero.)
    function invariant_AllocationSplitIsExact() public view {
        assertEq(handler.allocationViolations(), 0);
    }

    /// 5. Stake bookkeeping: totalStaked equals the sum of user stakes, totalShares the sum of user
    ///    shares, every user's shares lie between 1.0x and 1.5x of their stake, and the chef always
    ///    holds at least totalStaked tokens (donations can only add), so every user can withdraw.
    function invariant_StakeAccounting() public view {
        address[] memory users = handler.getUsers();
        for (uint256 p = 0; p < handler.poolCount(); p++) {
            (IERC20 token,,,, uint256 totalStaked, uint256 totalShares) = chef.poolInfo(p);
            uint256 sum;
            uint256 shareSum;
            for (uint256 u = 0; u < users.length; u++) {
                (uint256 staked,,, uint256 shares,,) = chef.userInfo(p, users[u]);
                sum += staked;
                shareSum += shares;
                assertGe(shares, staked, "boost below 1.0x");
                assertLe(shares, (staked * 15_000) / 10_000, "boost above 1.5x");
            }
            assertEq(sum, totalStaked, "sum of stakes");
            assertEq(shareSum, totalShares, "sum of shares");
            assertGe(token.balanceOf(address(chef)), totalStaked, "chef holds every stake");
        }
    }

    /// Runs after each invariant campaign: fails if the allocation check never executed,
    /// so this suite can't silently become vacuous the way v1's invariant 3 was.
    function afterInvariant() public view {
        assertGt(handler.allocationChecks(), 0, "allocation check never ran");
    }
}
