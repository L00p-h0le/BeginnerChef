// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title BeginnerChef
/// @notice MasterChef-style multi-pool staking. Users stake an ERC20 in a pool and earn a single
///         pre-funded reward token, streamed per second and split across pools by `allocPoint`.
///         Stakers may lock their position for 30 or 90 days to earn a 1.25x or 1.5x reward boost.
/// @dev Reward-debt accounting over *shares*: shares = stakedAmount × boost. For each pool,
///      `accRewardPerShare` is the cumulative reward earned by one share since the pool was created
///      (scaled by ACC_PRECISION). A user's pending reward is
///      `shares * accRewardPerShare / ACC_PRECISION - rewardDebt`, where `rewardDebt` is that product
///      at the user's last checkpoint.
contract BeginnerChef is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------
    // Types & storage
    // ------------------------------------------------------------------

    struct UserInfo {
        uint256 stakedAmount; // tokens the user has staked in the pool
        uint256 rewardDebt; // shares * accRewardPerShare / ACC_PRECISION at the last checkpoint
        uint256 unpaidRewards; // rewards owed but not yet paid (reward shortfall, or settled by kick())
        uint256 shares; // stakedAmount * boost / BPS: what rewards are proportional to
        uint256 lockTier; // 0 = flexible, 1 = 30 days, 2 = 90 days
        uint256 lockEnd; // no withdrawals before this timestamp
    }

    struct PoolInfo {
        IERC20 stakedToken; // token staked in this pool
        uint256 allocPoint; // pool weight; its share of emissions is allocPoint / totalAllocPoint
        uint256 lastRewardTime; // timestamp up to which this pool's rewards are accounted
        uint256 accRewardPerShare; // cumulative rewards per share, scaled by ACC_PRECISION
        uint256 totalStaked; // sum of every user's stakedAmount (NOT balanceOf, so donations don't count)
        uint256 totalShares; // sum of every user's shares: the reward denominator
    }

    /// @notice Fixed-point scale for accRewardPerShare.
    uint256 public constant ACC_PRECISION = 1e18;
    /// @notice Basis points: 10_000 = 1.0x.
    uint256 public constant BPS = 10_000;
    uint256 public constant LOCK_TIERS = 3;

    IERC20 public immutable rewardToken;
    uint256 public rewardPerSecond;
    /// @notice Emissions stop at this timestamp; nothing accrues after it.
    uint256 public endTime;
    uint256 public totalAllocPoint;

    PoolInfo[] public poolInfo;
    mapping(uint256 => mapping(address => UserInfo)) public userInfo;
    /// @notice True if a pool already exists for this token (each token can back at most one pool).
    mapping(IERC20 => bool) public isPoolToken;

    // ------------------------------------------------------------------
    // Errors & events
    // ------------------------------------------------------------------

    error InvalidPool();
    error PoolAlreadyExists();
    error RewardTokenNotStakeable();
    error ZeroAddress();
    error WithdrawExceedsStake();
    error InvalidEndTime();
    error PermitFailed();
    error InvalidLockTier();
    error LockDowngrade();
    error StillLocked(uint256 lockEnd);

    event Deposit(address indexed user, uint256 indexed pid, uint256 amount);
    event Withdraw(address indexed user, uint256 indexed pid, uint256 amount);
    event EmergencyWithdraw(address indexed user, uint256 indexed pid, uint256 amount);
    event Harvest(address indexed user, uint256 indexed pid, uint256 paid, uint256 stillOwed);
    event Locked(address indexed user, uint256 indexed pid, uint256 tier, uint256 lockEnd);
    event Kicked(address indexed user, uint256 indexed pid);
    event PoolAdded(uint256 indexed pid, IERC20 indexed stakedToken, uint256 allocPoint);
    event PoolSet(uint256 indexed pid, uint256 oldAllocPoint, uint256 newAllocPoint);
    event RewardPerSecondUpdated(uint256 oldRate, uint256 newRate);
    event EndTimeUpdated(uint256 oldEndTime, uint256 newEndTime);
    event Funded(address indexed from, uint256 amount);

    modifier validPool(uint256 pid) {
        if (pid >= poolInfo.length) revert InvalidPool();
        _;
    }

    /// @param _rewardToken Token paid out as rewards. It must be funded separately (see `fund`).
    /// @param _rewardPerSecond Total emission across all pools, in reward-token wei per second.
    /// @param _endTime Timestamp at which emissions stop. Must be in the future.
    constructor(IERC20 _rewardToken, uint256 _rewardPerSecond, uint256 _endTime) Ownable(msg.sender) {
        if (address(_rewardToken) == address(0)) revert ZeroAddress();
        if (_endTime <= block.timestamp) revert InvalidEndTime();
        rewardToken = _rewardToken;
        rewardPerSecond = _rewardPerSecond;
        endTime = _endTime;
    }

    // ------------------------------------------------------------------
    // Lock tiers
    // ------------------------------------------------------------------

    /// @notice Lock duration and reward boost of a tier. Constants: the owner can't change the deal.
    function lockTier(uint256 tier) public pure returns (uint256 duration, uint256 boostBps) {
        if (tier == 0) return (0, 10_000); // flexible, 1.0x
        if (tier == 1) return (30 days, 12_500); // 1.25x
        if (tier == 2) return (90 days, 15_000); // 1.5x
        revert InvalidLockTier();
    }

    /// @notice All tiers at once, for frontends.
    function lockTiers() external pure returns (uint256[3] memory durations, uint256[3] memory boostsBps) {
        for (uint256 t = 0; t < LOCK_TIERS; ++t) {
            (durations[t], boostsBps[t]) = lockTier(t);
        }
    }

    // ------------------------------------------------------------------
    // Admin
    // ------------------------------------------------------------------

    /// @notice Create a pool. Each token may back only one pool, and the reward token can't be staked.
    /// @dev Fee-on-transfer tokens are supported (deposits credit the amount actually received);
    ///      rebasing tokens are NOT (balances change without transfers).
    function add(uint256 _allocPoint, IERC20 _stakedToken) external onlyOwner {
        if (address(_stakedToken) == address(0)) revert ZeroAddress();
        if (_stakedToken == rewardToken) revert RewardTokenNotStakeable();
        if (isPoolToken[_stakedToken]) revert PoolAlreadyExists();

        // Lock in every pool's rewards at the OLD totalAllocPoint before it changes.
        massUpdatePools();

        isPoolToken[_stakedToken] = true;
        totalAllocPoint += _allocPoint;
        poolInfo.push(
            PoolInfo({
                stakedToken: _stakedToken,
                allocPoint: _allocPoint,
                lastRewardTime: block.timestamp,
                accRewardPerShare: 0,
                totalStaked: 0,
                totalShares: 0
            })
        );
        emit PoolAdded(poolInfo.length - 1, _stakedToken, _allocPoint);
    }

    /// @notice Change a pool's weight. Rewards already accrued are not affected.
    function set(uint256 _pid, uint256 _allocPoint) external onlyOwner validPool(_pid) {
        massUpdatePools();
        uint256 old = poolInfo[_pid].allocPoint;
        totalAllocPoint = totalAllocPoint - old + _allocPoint;
        poolInfo[_pid].allocPoint = _allocPoint;
        emit PoolSet(_pid, old, _allocPoint);
    }

    /// @notice Change the global emission rate. Applies from now on, never retroactively.
    function setRewardPerSecond(uint256 _rewardPerSecond) external onlyOwner {
        massUpdatePools();
        emit RewardPerSecondUpdated(rewardPerSecond, _rewardPerSecond);
        rewardPerSecond = _rewardPerSecond;
    }

    /// @notice Extend or shorten the emission period. The new end must be in the future.
    /// @dev massUpdatePools() first moves every pool's clock to now, so if emissions had already ended,
    ///      the gap between the old end and now is skipped rather than paid out retroactively.
    function setEndTime(uint256 _endTime) external onlyOwner {
        if (_endTime <= block.timestamp) revert InvalidEndTime();
        massUpdatePools();
        emit EndTimeUpdated(endTime, _endTime);
        endTime = _endTime;
    }

    /// @notice Add reward tokens to the contract. Anyone may fund; the caller must approve first.
    function fund(uint256 amount) external {
        rewardToken.safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    // ------------------------------------------------------------------
    // User actions
    // ------------------------------------------------------------------

    /// @notice Stake `amount` in pool `_pid`, paying out pending rewards first. `deposit(pid, 0)` is a harvest.
    ///         Adding tokens to a locked position restarts its lock for the full tier duration.
    function deposit(uint256 _pid, uint256 amount) external nonReentrant validPool(_pid) {
        _deposit(_pid, amount, false, 0);
    }

    /// @notice Stake and lock the WHOLE position in `tier` (0 flexible, 1 = 30 days 1.25x, 2 = 90 days 1.5x).
    ///         While locked you may stay or move up a tier, never down. The lock restarts from now.
    function depositLocked(uint256 _pid, uint256 amount, uint256 tier) external nonReentrant validPool(_pid) {
        _deposit(_pid, amount, true, tier);
    }

    /// @notice Deposit using an EIP-2612 signature instead of a separate approve transaction.
    /// @dev The permit is wrapped in try/catch: anyone who sees the signature in the mempool can submit
    ///      it first, which would make our permit() call revert. If that happened, the allowance already
    ///      exists, so we only fail when it is actually missing.
    function depositWithPermit(uint256 _pid, uint256 amount, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
        validPool(_pid)
    {
        IERC20 token = poolInfo[_pid].stakedToken;
        try IERC20Permit(address(token)).permit(msg.sender, address(this), amount, deadline, v, r, s) {}
        catch {
            if (token.allowance(msg.sender, address(this)) < amount) revert PermitFailed();
        }
        _deposit(_pid, amount, false, 0);
    }

    /// @notice Unstake `amount` from pool `_pid` and receive pending rewards. Reverts while locked
    ///         (except for `amount == 0`, which is a harvest).
    function withdraw(uint256 _pid, uint256 amount) external nonReentrant validPool(_pid) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        if (amount > user.stakedAmount) revert WithdrawExceedsStake();
        if (amount > 0 && block.timestamp < user.lockEnd) revert StillLocked(user.lockEnd);

        updatePool(_pid);
        uint256 pending = _pending(pool, user);

        // Effects
        user.stakedAmount -= amount;
        pool.totalStaked -= amount;
        _syncShares(pool, user);

        // Interactions
        _payReward(_pid, user, pending);
        pool.stakedToken.safeTransfer(msg.sender, amount);
        emit Withdraw(msg.sender, _pid, amount);
    }

    /// @notice Claim pending rewards without changing the stake.
    function harvest(uint256 _pid) external nonReentrant validPool(_pid) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];

        updatePool(_pid);
        uint256 pending = _pending(pool, user);
        _syncShares(pool, user); // also drops an expired boost
        _payReward(_pid, user, pending);
    }

    /// @notice Drop an EXPIRED lock's boost back to 1.0x. Anyone may call it.
    /// @dev Boosts are stored as shares, which only change when the user interacts. Without kick(), a user
    ///      whose lock ended could keep earning the boost indefinitely by never touching the pool. The
    ///      user's rewards up to now are settled into `unpaidRewards` (not paid to the caller), so kicking
    ///      never costs the user anything they already earned.
    function kick(uint256 _pid, address _user) external nonReentrant validPool(_pid) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][_user];
        if (user.lockTier == 0 || block.timestamp < user.lockEnd) return; // nothing to do

        updatePool(_pid);
        user.unpaidRewards += _pending(pool, user);
        _syncShares(pool, user);
        emit Kicked(_user, _pid);
    }

    /// @notice Withdraw the whole stake immediately, forfeiting all rewards (including unpaid ones).
    ///         Works even while locked: the safety hatch must always open, and losing every reward
    ///         (the reason to lock in the first place) is the penalty.
    /// @dev Deliberately touches no reward logic, so it keeps working even if reward accounting breaks.
    function emergencyWithdraw(uint256 _pid) external nonReentrant validPool(_pid) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];
        uint256 amount = user.stakedAmount;

        pool.totalStaked -= amount;
        pool.totalShares -= user.shares;
        delete userInfo[_pid][msg.sender]; // stake, shares, debt, unpaid rewards and lock all cleared

        pool.stakedToken.safeTransfer(msg.sender, amount);
        emit EmergencyWithdraw(msg.sender, _pid, amount);
    }

    // ------------------------------------------------------------------
    // Accounting
    // ------------------------------------------------------------------

    /// @notice Bring a pool's accumulator up to date.
    function updatePool(uint256 _pid) public validPool(_pid) {
        PoolInfo storage pool = poolInfo[_pid];
        if (block.timestamp <= pool.lastRewardTime) return;

        uint256 accrued = _accruedSinceLastUpdate(pool);
        if (accrued > 0) pool.accRewardPerShare += (accrued * ACC_PRECISION) / pool.totalShares;

        // Always move the clock to now, even past endTime: if emissions are later extended,
        // the period in which they were off must not be paid retroactively.
        pool.lastRewardTime = block.timestamp;
    }

    /// @notice Update every pool. Gas grows with the number of pools, so keep the pool count modest.
    function massUpdatePools() public {
        uint256 length = poolInfo.length;
        for (uint256 pid = 0; pid < length; ++pid) {
            updatePool(pid);
        }
    }

    /// @notice Rewards `_user` would receive if they harvested now (including previously unpaid rewards).
    function pendingRewards(uint256 _pid, address _user) external view validPool(_pid) returns (uint256) {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][_user];

        uint256 acc = pool.accRewardPerShare;
        if (block.timestamp > pool.lastRewardTime) {
            uint256 accrued = _accruedSinceLastUpdate(pool);
            if (accrued > 0) acc += (accrued * ACC_PRECISION) / pool.totalShares;
        }
        return (user.shares * acc) / ACC_PRECISION - user.rewardDebt + user.unpaidRewards;
    }

    function poolLength() external view returns (uint256) {
        return poolInfo.length;
    }

    // ------------------------------------------------------------------
    // Internal
    // ------------------------------------------------------------------

    function _deposit(uint256 _pid, uint256 amount, bool setTier, uint256 tier) internal {
        PoolInfo storage pool = poolInfo[_pid];
        UserInfo storage user = userInfo[_pid][msg.sender];

        updatePool(_pid);
        uint256 pending = _pending(pool, user);

        // Credit what actually arrived, not `amount`: for fee-on-transfer tokens they differ.
        // The pull happens before the bookkeeping that depends on it; nonReentrant guards the
        // external call, and nothing else reads this user's state in between.
        uint256 received = 0; // stays 0 for deposit(pid, 0), which is a harvest
        if (amount > 0) {
            uint256 balanceBefore = pool.stakedToken.balanceOf(address(this));
            pool.stakedToken.safeTransferFrom(msg.sender, address(this), amount);
            received = pool.stakedToken.balanceOf(address(this)) - balanceBefore;
        }
        user.stakedAmount += received;
        pool.totalStaked += received;

        bool locked = block.timestamp < user.lockEnd;
        if (setTier) {
            (uint256 duration,) = lockTier(tier); // reverts on an invalid tier
            if (locked && tier < user.lockTier) revert LockDowngrade();
            user.lockTier = tier;
            user.lockEnd = block.timestamp + duration;
            emit Locked(msg.sender, _pid, tier, user.lockEnd);
        } else if (locked && received > 0) {
            // New tokens join the locked position at its boost, so they lock for the full term too.
            // Otherwise: lock 1 wei for 90 days, top up a fortune the day before expiry, get 1.5x cheaply.
            (uint256 duration,) = lockTier(user.lockTier);
            user.lockEnd = block.timestamp + duration;
            emit Locked(msg.sender, _pid, user.lockTier, user.lockEnd);
        }

        _syncShares(pool, user);
        _payReward(_pid, user, pending);
        emit Deposit(msg.sender, _pid, received);
    }

    /// @dev Recompute the user's shares from stake and lock tier (dropping an expired lock to 1.0x),
    ///      update the pool total, and checkpoint rewardDebt. Call only after pending rewards are settled.
    function _syncShares(PoolInfo storage pool, UserInfo storage user) internal {
        if (user.lockTier != 0 && block.timestamp >= user.lockEnd) user.lockTier = 0;
        (, uint256 boost) = lockTier(user.lockTier);

        uint256 newShares = (user.stakedAmount * boost) / BPS;
        pool.totalShares = pool.totalShares - user.shares + newShares;
        user.shares = newShares;
        user.rewardDebt = (newShares * pool.accRewardPerShare) / ACC_PRECISION;
    }

    /// @dev Rewards this pool has earned between lastRewardTime and min(now, endTime).
    ///      Zero when nothing is staked or every pool's weight is 0 (avoids division by zero).
    function _accruedSinceLastUpdate(PoolInfo storage pool) internal view returns (uint256) {
        uint256 to = block.timestamp < endTime ? block.timestamp : endTime;
        if (to <= pool.lastRewardTime || pool.totalShares == 0 || totalAllocPoint == 0) return 0;
        return ((to - pool.lastRewardTime) * rewardPerSecond * pool.allocPoint) / totalAllocPoint;
    }

    function _pending(PoolInfo storage pool, UserInfo storage user) internal view returns (uint256) {
        return (user.shares * pool.accRewardPerShare) / ACC_PRECISION - user.rewardDebt;
    }

    /// @dev Pays `owed` plus any previously unpaid rewards, capped at the contract's reward balance.
    ///      The shortfall is stored in `user.unpaidRewards` BEFORE the transfer (checks-effects-interactions),
    ///      so running out of rewards never blocks a withdrawal and nobody loses what they earned.
    function _payReward(uint256 _pid, UserInfo storage user, uint256 owed) internal {
        uint256 total = owed + user.unpaidRewards;
        if (total == 0) return;

        uint256 available = rewardToken.balanceOf(address(this));
        uint256 paid = total > available ? available : total;
        user.unpaidRewards = total - paid;

        if (paid > 0) rewardToken.safeTransfer(msg.sender, paid);
        emit Harvest(msg.sender, _pid, paid, total - paid);
    }
}
