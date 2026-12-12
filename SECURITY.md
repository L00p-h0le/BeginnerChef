# Security Assumptions and Supported Configurations

This document lists the design assumptions, supported configurations and tested threat vectors for the `BeginnerChef` staking contract: what it protects against, what it deliberately does not, and how each claim is verified.

> **Versions.** *v1* is the contract currently deployed on Sepolia. *v2* is the source in this repository, including optional lock-for-boost staking (#14–16). Several v1 issues below were found by the test suite and fixed in v2. Each entry states which version it applies to.

## Summary

| # | Threat | v1 (deployed) | v2 (this repo) | Verified by |
|---|---|---|---|---|
| 1 | Fee-on-transfer staking tokens | Users can steal each other's principal | **Supported**: deposits credit the amount actually received | `test_FeeOnTransfer_CreditsActualReceived` |
| 2 | Donation / first-depositor | No theft, but rewards diluted | **Fixed**: rewards use `totalStaked`, not `balanceOf` | `test_DonationAttack_NoLongerDilutes`, invariant `StakeAccounting` (handler donates) |
| 3 | Reentrancy via malicious token | Protected | Protected | `test_Reentrancy_BlocksMaliciousToken` |
| 4 | Rounding at tiny stakes | Safe (rounds to 0) | Safe | `test_RoundingPrecisionDust` |
| 5 | Precision loss in large pools | Whole reward intervals can round to 0 (1e12 scale) | **Fixed**: 1e18 scale | `test_Precision_LargePoolSmallRewardStillAccrues` |
| 6 | All pools set to `allocPoint = 0` | Deposits/withdrawals revert (division by zero) | **Fixed** | `test_ZeroTotalAlloc_DoesNotBrickPool`, invariant handler |
| 7 | Reward balance exhausted | Withdrawals revert, trapping principal | **Fixed**: shortfall tracked in `unpaidRewards` | `test_Underfunded_*`, `test_EmergencyWithdraw_ClearsUnpaidRewards` |
| 8 | Staking token == reward token | Unsupported, not enforced | **Enforced** (`RewardTokenNotStakeable`) | `test_Add_RevertsOnRewardToken` |
| 9 | Duplicate staking token across pools | Unsupported, not enforced | **Enforced** (`PoolAlreadyExists`) | `test_Add_RevertsOnDuplicateToken` |
| 10 | Emissions outliving funding | Unbounded emissions | **Bounded** by `endTime` | `test_EndTime_StopsAccrual` |
| 11 | Retroactive payout after re-enabling emissions | n/a | **Prevented** | `test_SetEndTime_ExtensionDoesNotPayTheGap`, invariant `OwedPlusPaidNeverExceedsEmitted` |
| 12 | Permit front-running (griefing) | n/a | **Handled** with try/catch | `test_DepositWithPermit_SurvivesFrontRun` |
| 13 | Ownership transferred to a wrong address | Single-step | **Two-step** (`Ownable2Step`) | `test_Ownership_IsTwoStep` |
| 14 | Lock gaming: lock 1 wei, top up just before expiry | n/a | **Prevented**: adding to a locked position restarts the full lock | `test_Lock_TopUpWhileLockedRestartsLock` |
| 15 | Keeping a boost after the lock ends | n/a | **Prevented**: expired boosts drop to 1× on the user's next action, or anyone can `kick()` | `test_Kick_DropsExpiredBoost_KeepsEarnedRewards`, invariant `StakeAccounting` |
| 16 | Escaping or shortening a lock | n/a | **Enforced** (`StillLocked`, `LockDowngrade`); `emergencyWithdraw` still works but forfeits rewards | `test_Lock_WithdrawRevertsWhileLocked_HarvestStillWorks`, `test_Lock_CannotDowngradeWhileLocked`, `test_EmergencyWithdraw_WorksWhileLocked` |
| — | Rebasing tokens | Unsupported | Unsupported | Documented assumption |

---

## Tested Threat Vectors

### 1. Fee-on-Transfer Tokens
**Threat:** Tokens that charge a fee on transfer make the amount the contract receives smaller than the `amount` passed to `deposit()`.
**v1:** Credited `amount`. In the test, Alice deposits 100 (the contract receives 90) and is credited 100. She then withdraws 100, taking 10 of Bob's tokens, and Bob's withdrawal reverts.
**v2:** `_deposit()` measures `balanceOf(this)` before and after `safeTransferFrom` and credits the difference. Books always match balances, and every user can exit. Withdrawals still pay the token's own fee, which is the token's behavior, not the contract's.
**Test:** `test_FeeOnTransfer_CreditsActualReceived()`.

### 2. First-Depositor / Donation Attack
**Threat:** Someone transfers staking tokens directly to the contract, bypassing `deposit()`.
**v1:** `updatePool()` used `stakedToken.balanceOf(address(this))` as the reward denominator. A 900-token donation into a 100-token pool cut honest stakers' rewards by 90%. No principal could be stolen, since stakes are tracked per user rather than as shares.
**v2:** Each pool tracks `totalStaked`, changed only by `deposit`/`withdraw`/`emergencyWithdraw`. Donations are ignored by the reward math. They stay stuck in the contract, which only harms the donor.
**Tests:** `test_DonationAttack_NoLongerDilutes()`. The invariant handler also donates randomly while `invariant_StakeAccounting` and `invariant_AllocationSplitIsExact` hold.

### 3. Reentrancy via Malicious Token
**Threat:** A token calls back into the chef during `transferFrom`.
**Conclusion:** **Protected.** Every state-changing external function is `nonReentrant`. `MockMalicious` re-enters `deposit()` and the call reverts.
**Test:** `test_Reentrancy_BlocksMaliciousToken()`.

### 4. Rounding / Precision Dust at Small Stakes
**Threat:** A 1-wei stake beside a huge stake could revert or miscalculate.
**Conclusion:** **Safe.** The tiny stake's reward rounds down to 0. Nothing reverts and no accounting is corrupted.
**Test:** `test_RoundingPrecisionDust()`.

### 5. Precision Loss in Large Pools
**Threat:** `accRewardPerShare += reward * PRECISION / totalStaked`. When `reward * PRECISION < totalStaked`, the increment rounds to zero and **the whole interval's reward is lost**, not just dust. With v1's `1e12`, that happens for a 1e9-token pool whenever an update interval's reward is under 0.001 tokens. Frequent interactions in a large pool would silently burn emissions.
**v2:** `ACC_PRECISION = 1e18` moves the threshold to 1e9 wei. Overflow headroom stays large: even a 1-wei pool accumulating 4M tokens of rewards reaches only about 1e42, far below 2^256 ≈ 1e77.
**Test:** `test_Precision_LargePoolSmallRewardStillAccrues()` (a 1e9-token pool, 1e12 wei/s, updated every second).

### 6. All Pools Set to Zero Allocation
**Threat:** The owner sets every pool to `allocPoint = 0`, so `totalAllocPoint == 0`.
**v1:** `updatePool()` divides by `totalAllocPoint`, so every deposit and withdrawal panics. The only exit is `emergencyWithdraw()`, which forfeits rewards.
**v2:** A zero total allocation is treated like an empty pool: the clock advances and nothing accrues. Rewards earned earlier remain claimable.
**Tests:** `test_ZeroTotalAlloc_DoesNotBrickPool()`. The invariant handler's `setPool` can choose 0.

### 7. Reward Balance Exhausted
**Threat:** The contract owes more rewards than it holds.
**v1:** `safeTransfer(pendingReward)` reverts, and because it runs before the principal transfer, **withdrawals revert too**.
**v2:** `_payReward()` pays `min(owed, balance)` and stores the rest in `UserInfo.unpaidRewards` (written before the transfer). The remainder appears in `pendingRewards()` and is paid on the next interaction after a refund. `emergencyWithdraw()` forfeits it.
**Tests:** `test_Underfunded_PaysPartialThenRemainderAfterRefund()`, `test_EmergencyWithdraw_ClearsUnpaidRewards()`. The invariant handler varies the rate up to 20 tokens/s against finite funding, so shortfalls occur during fuzzing.

### 8–9. Reward Token as Staking Token / Duplicate Staking Tokens
**v1:** Documented as unsupported but not enforced. With `balanceOf`-based accounting, either mistake corrupted reward math: reward reserves counted as stake, or one balance counted by two pools.
**v2:** `add()` reverts with `RewardTokenNotStakeable` or `PoolAlreadyExists` (tracked in `isPoolToken`). With per-pool `totalStaked`, even a duplicate would no longer double-count, but the check stops the mistake at the source.

### 10–11. Emission Schedule
**Threat:** Emissions that run forever eventually exceed funding. When the owner re-enables emissions after they ended, the off period could be paid out retroactively.
**v2:** `endTime` caps accrual at `min(now, endTime)`. The deploy script sets `endTime = start + funding / rewardPerSecond`. `updatePool()` always moves `lastRewardTime` to `now` (even past `endTime`), and `setEndTime()`/`setRewardPerSecond()` call `massUpdatePools()` first, so changes only apply from the moment they're made.
**Tests:** `test_EndTime_StopsAccrual()`, `test_SetEndTime_ExtensionDoesNotPayTheGap()`, `test_SetRewardPerSecond_NotRetroactive()`.

### 12. Permit Front-Running
**Threat:** `depositWithPermit()` passes a signature that anyone in the mempool can submit to `token.permit()` first. The nonce is then used, so a naive `permit()` call inside our function reverts and blocks the deposit (griefing).
**v2:** The permit call is wrapped in `try/catch`. If it fails, the deposit continues as long as the allowance exists, and reverts with `PermitFailed` otherwise.
**Tests:** `test_DepositWithPermit_SurvivesFrontRun()`, `test_DepositWithPermit_RevertsOnBadSignature()`.

### 13. Ownership Transfer
**v2:** `Ownable2Step`: `transferOwnership()` only nominates. The new owner must call `acceptOwnership()`, so a typo can't hand the contract to an address nobody controls.

### 14–16. Locks and Boosts
A locked position earns on **shares** = stake × boost (1.0× flexible, 1.25× for 30 days, 1.5× for 90 days), and `totalShares` is the reward denominator. Boosts don't add emissions: they shift a pool's fixed emission toward lockers, so the totals in #1 and #11 still hold. The tiers are `pure` constants, so the owner can't change a deal after users lock.
- **Top-up gaming (#14):** without a rule, a user could lock 1 wei for 90 days and deposit a fortune the day before expiry, getting 1.5× on it for a day. Any deposit into a locked position restarts the lock for the full term.
- **Stale boosts (#15):** shares only change when a user interacts, so a user whose lock ended could keep earning 1.5× by never touching the pool. The boost drops on their next action, and `kick(pid, user)` lets anyone drop it earlier. `kick` first moves the user's earned rewards into `unpaidRewards` and pays nothing to the caller, so it can't cost the user anything they earned.
- **Escaping locks (#16):** `withdraw` reverts with `StillLocked(lockEnd)` (`withdraw(pid, 0)` and `harvest` stay open), and a locked position can only stay at or move to a higher tier. `emergencyWithdraw` is never blocked: the safety hatch must always open, and forfeiting every reward is the penalty.

---

## Invariant Suite

`test/Invariant/BeginnerChef.invariant.t.sol` runs random sequences of 13 actions: add/set pools, change rate and end time, fund, deposit, deposit-with-lock, withdraw, harvest, kick, emergency-withdraw, donate, and time warps. That's 256 runs × 500 calls. After every sequence:

1. **OwedPlusPaidNeverExceedsEmitted**: rewards paid plus still owed ≤ Σ rate × active seconds.
2. **PaidNeverExceedsFunded**: the contract never pays more than it received.
3. **AccumulatorMonotonic**: no pool's `accRewardPerShare` ever decreases.
4. **AllocationSplitIsExact**: in every time window, each pool's accrual (measured over `totalShares`) equals `emitted × allocPoint / totalAllocPoint` within rounding.
5. **StakeAccounting**: `totalStaked` = Σ user stakes and `totalShares` = Σ user shares, every user's shares are between 1.0× and 1.5× their stake, and the contract holds at least `totalStaked` of each token.

**Mutation check.** To confirm the invariants can fail, two bugs were injected temporarily. Re-paying the emissions gap was caught by #1. The v1 `balanceOf` denominator was caught by #4.

*(v1's allocation invariant was vacuous: it measured a window of length zero and always returned early. v2 measures it inside the handler and fails the campaign if the check never ran.)*

---

## Static Analysis (Slither 0.11.6)

`slither . --config-file slither.config.json` (libraries, tests, scripts and mocks excluded): 35 results across 6 detectors, all triaged.

| Detector | Count | Triage |
|---|---|---|
| `reentrancy-no-eth` / `reentrancy-benign` | 2 | `depositWithPermit()` calls `token.permit()` before writing state. **Accepted:** the function is `nonReentrant`, the token was approved for listing by the owner, and no state has changed before the call, so even a read-only reentrant view sees consistent state. |
| `incorrect-equality` | 4 | `totalShares == 0` / `totalAllocPoint == 0`, and `tier == 0/1/2` in `lockTier()`. **False positive:** these are internal bookkeeping values and tier ids, not manipulable balances. |
| `divide-before-multiply` | 1 | `_syncShares()`: `shares = stake × boost / BPS`, then `rewardDebt = shares × acc / 1e18`. **Intended:** debt must be computed from the *stored* (rounded) shares, because `_pending()` uses the same stored value. Computing it from the unrounded product would make the two disagree by up to 1 share's worth. |
| `timestamp` | 11 | **Accepted:** emissions and locks are time-based by design. Validators can shift `block.timestamp` by seconds, which is negligible against 30/90-day locks and a ~231-day schedule. (Some hits, like `pid < length`, are detector noise.) |
| `naming-convention` | 17 | **Accepted:** `_param` naming kept for MasterChef familiarity. |

*(An earlier `uninitialized-local` hit on `received` in `_deposit()` was addressed by initializing it explicitly to `0`.)*

`forge lint` reports only `block-timestamp` notes, triaged as above.

---

## Unsupported Configurations

- **Rebasing tokens** (balances change without transfers, e.g. stETH): `totalStaked` would drift from the real balance. Wrap them first (e.g. wstETH).
- **Large numbers of pools:** `massUpdatePools()` loops over every pool, and `add`/`set`/`setRewardPerSecond`/`setEndTime` call it. Gas grows linearly, so the owner should keep the pool count modest (tens, not thousands).
- **Malicious or upgradeable staking tokens:** the owner decides which tokens get pools. A token that can blacklist the chef or change transfer logic can freeze its own pool (other pools are unaffected).
- **Owner trust:** the owner can reweight pools, change the rate and shorten emissions *going forward*. They cannot touch user principal or rewards already earned. There is no timelock; in production, the owner should be a multisig behind a timelock.
