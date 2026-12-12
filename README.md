# BeginnerChef: Multi-Pool Staking with Lock Boosts

[![Contracts CI](https://github.com/L00p-h0le/BeginnerChef/actions/workflows/contracts.yml/badge.svg)](https://github.com/L00p-h0le/BeginnerChef/actions/workflows/contracts.yml)
[![Frontend CI](https://github.com/L00p-h0le/BeginnerChef/actions/workflows/frontend.yml/badge.svg)](https://github.com/L00p-h0le/BeginnerChef/actions/workflows/frontend.yml)
![Solidity](https://img.shields.io/badge/Solidity-0.8.30-363636?logo=solidity)
![Foundry](https://img.shields.io/badge/Built%20with-Foundry-FFDB1C)
![Coverage](https://img.shields.io/badge/coverage-100%25-brightgreen)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A MasterChef-style staking protocol built from scratch: a Solidity contract that streams one reward token across several weighted pools, optional 30/90-day locks for a reward boost, a React + wagmi dApp that works without a wallet, a subgraph, and a test suite running from fuzzing and invariants to real-browser tests against a local chain.

**Live demo:** _add your Vercel URL here_ · **Contract (Sepolia, v1):** [`0x389F…3086`](https://sepolia.etherscan.io/address/0x389F8290344516f2973E5E5f145537d6b7613086) (verified)

![Dashboard: four pools with lock boosts and APR ranges](docs/media/dashboard.png)

---

## Contents

- [Highlights](#highlights)
- [Architecture](#architecture)
- [How rewards work](#how-rewards-work)
- [Lock-for-boost](#lock-for-boost)
- [Found by testing, fixed in v2](#found-by-testing-fixed-in-v2)
- [Testing](#testing)
- [Security](#security)
- [The dApp](#the-dapp)
- [Project structure](#project-structure)
- [Local development](#local-development)
- [Deployment](#deployment)
- [Lessons learned](#lessons-learned)

---

## Highlights

- **Multi-pool, weighted emissions.** One contract, many pools; each pool gets `allocPoint / totalAllocPoint` of a per-second emission. Reweighting never changes rewards already earned.
- **Lock-for-boost.** Stake flexibly (1.0×) or lock for 30 days (1.25×) or 90 days (1.5×). Boosts redistribute the pool's fixed emission toward lockers; they never mint extra.
- **A bounded, pre-funded schedule.** No mint rights. Emissions stop at `endTime`, anyone can `fund()`, and if rewards run short, principal stays withdrawable and the shortfall is recorded as an IOU (`unpaidRewards`).
- **Gasless approvals.** `depositWithPermit` (EIP-2612), hardened against permit front-running.
- **Verified heavily:** 50 unit and fuzz tests, 5 invariants over random sequences of 13 actions, **100% line/branch coverage**, mutation-checked invariants, Slither triaged in [`SECURITY.md`](./SECURITY.md).
- **A dApp that works without a wallet:** live TVL and per-pool APR, staking with lock selection, history from a subgraph or raw logs, and a TVL chart. Covered by 42 unit tests and Playwright end-to-end tests that time-travel a local Anvil chain.

---

## Architecture

```mermaid
flowchart LR
    U([User]) --> FE["React dApp<br/>wagmi · viem · react-query"]
    FE -- "reads (multicall, no wallet needed)" --> RPC[(Sepolia RPC)]
    FE -- "writes (injected wallet)" --> W[Wallet]
    W --> RPC
    RPC --> CHEF["BeginnerChef<br/>pools · locks · emissions"]
    CHEF <-- "stake / withdraw" --> ST["Staking tokens<br/>mETH · mUSDC · mBTC · mSOL"]
    CHEF -- "pay rewards" --> RWD[RWD reward token]
    CHEF -. events .-> SG["Subgraph<br/>(The Graph)"]
    FE -- "history: GraphQL<br/>(falls back to eth_getLogs)" --> SG
```

| Layer | Stack |
|---|---|
| Contracts | Solidity 0.8.30, OpenZeppelin v5 (`Ownable2Step`, `ReentrancyGuard`, `SafeERC20`, `ERC20Permit`), Foundry |
| Indexing | The Graph (AssemblyScript mappings, daily TVL snapshots) |
| Frontend | React 19, Vite, TypeScript, wagmi + viem, TanStack Query, Tailwind |
| Testing | forge (unit, fuzz, invariant, coverage), Slither, Vitest + Testing Library, Playwright + Anvil |
| CI | GitHub Actions: contracts (fmt, build, tests, coverage, gas snapshot), frontend (lint, types, unit, build, e2e), subgraph build |

---

## How rewards work

Paying every staker every second would be unbounded gas. MasterChef's trick is to make each update O(1) with two numbers:

- **`accRewardPerShare`** (per pool): the total reward one share has earned since the pool began, scaled by `1e18`. Every interaction first brings it up to date:
  `acc += (seconds × rewardPerSecond × allocPoint / totalAllocPoint) × 1e18 / totalShares`
- **`rewardDebt`** (per user): `shares × acc` at the user's last checkpoint, i.e. the part of the accumulator they were *not* around for.

`pending = shares × acc / 1e18 − rewardDebt`

### Worked example
One pool, 10 RWD/s. Alice stakes 100 at t=0; Bob stakes 300 at t=10.

| Time | Event | `acc` (per share) | Alice: shares × acc − debt | Bob: shares × acc − debt |
|---|---|---|---|---|
| 0 | Alice deposits 100 | 0 | 100 × 0 − **0** = 0 | n/a |
| 10 | Pool updated: 100 RWD over 100 shares | 0 + 1 = **1** | 100 × 1 − 0 = 100 | n/a |
| 10 | Bob deposits 300, debt = 300 × 1 | 1 | 100 | 300 × 1 − **300** = 0 |
| 20 | Pool updated: 100 RWD over 400 shares | 1 + 0.25 = **1.25** | 100 × 1.25 − 0 = **125** | 300 × 1.25 − 300 = **75** |

Alice earns everything for the first 10 s, then the next 100 RWD splits 1:3. Bob's debt of 300 is exactly the share of the accumulator from before he joined. (This is `test_TwoStakers_ProportionalSplit`.)

**Order matters.** Every action runs *update pool → settle the user's pending rewards → change stake → reset debt*. Changing the stake before updating would let a new depositor dilute rewards earned before they arrived. `add()`, `set()`, `setRewardPerSecond()` and `setEndTime()` update **every** pool first, so a parameter change never applies retroactively.

---

## Lock-for-boost

Rewards are paid per **share**, where `shares = stake × boost`:

| Tier | Lock | Boost |
|---|---|---|
| 0 | none | 1.0× |
| 1 | 30 days | 1.25× |
| 2 | 90 days | 1.5× |

Example: Alice stakes 100 flexible (100 shares), Bob stakes 100 locked 90 days (150 shares). Over the same period, the pool's 1,000 RWD splits **400 / 600**. The pool still gets exactly its `allocPoint` share, so boosts are a redistribution, not inflation, and the solvency invariants didn't change.

The rules close the obvious exploits (each has a test):
- **Lock 1 wei, top up the day before expiry.** Adding to a locked position restarts the full lock.
- **Keep a 1.5× boost after the lock ends.** An expired boost drops to 1× on your next action, and anyone can `kick(pid, user)` it earlier. A kick banks the user's earned rewards, so it can't cost them anything.
- **Escape a lock.** `withdraw` reverts `StillLocked`, and you can't move to a lower tier. Harvesting stays open, and `emergencyWithdraw` always works (forfeiting rewards is the penalty).
- **Owner changes the deal.** Tiers are `pure` constants.

<p align="center"><img src="docs/media/pool-card-locked.png" width="420" alt="Pool card with an active 90-day lock" /></p>

---

## Found by testing, fixed in v2

The live Sepolia deployment is **v1**. Writing the tests and invariants for it surfaced these issues, which this repository's **v2** fixes:

| Issue in v1 | How it was found | Fix in v2 |
|---|---|---|
| Donated tokens diluted every staker's rewards (denominator was `balanceOf`) | Unit test, then a mutation test against the new invariant | Internal `totalStaked` / `totalShares` |
| Fee-on-transfer tokens let users withdraw more than they really deposited | Adversarial mock token test | Credit the balance difference actually received |
| Setting every pool's weight to 0 bricked deposits (division by zero) | Invariant handler | Guarded accrual |
| An empty reward balance made withdrawals revert, trapping principal | Unit test | Pay what's available, record the rest in `unpaidRewards` |
| `1e12` precision zeroed whole reward intervals in large pools | Precision test with a 1e9-token pool | `1e18` precision |
| Duplicate pools / reward token as a staking token were allowed | Review + tests | Enforced on-chain |
| Unbounded emissions, no way to change the rate | Design review | `endTime`, `setRewardPerSecond`, `setEndTime`, permissionless `fund` |
| The v1 allocation invariant was **vacuous** (measured a zero-length window) | Reading the invariant critically | Checked inside the handler, plus `afterInvariant` asserts it actually ran |

---

## Testing

| Suite | What | Count |
|---|---|---|
| Unit + fuzz | Reward math, every revert path, events, permits, locks, kick, edge cases | 50 |
| Invariants | 13 random actions (incl. admin changes, donations, locks, kicks, time warps), 128k+ calls per invariant, 0 reverts | 5 |
| Coverage | `src/BeginnerChef.sol` | 100% lines, statements, branches, functions |
| Mutation check | Two injected bugs, each caught by an invariant | 2/2 |
| Static analysis | Slither (35 results, all triaged), `forge lint` | see [`SECURITY.md`](./SECURITY.md) |
| Frontend unit | APR math, lock logic, history grouping, TVL series, hook decisions, chart accessibility | 42 |
| End-to-end | Real browser + Anvil: mint → lock 90 d → time travel → claim → blocked withdraw → unlock → withdraw; and a permit-only flexible stake | 2 |

**The invariants:**
1. Rewards paid + still owed ≤ what the emission schedule could have produced.
2. Rewards paid ≤ rewards funded.
3. No pool's accumulator ever decreases.
4. In every time window, each pool accrues exactly `allocPoint / totalAllocPoint` of emissions (within rounding).
5. Stakes and shares add up, every user's boost is between 1.0× and 1.5×, and the contract always holds every staked token.

The e2e tests earned their keep: they found that the UI used the browser clock for things the contract checks against `block.timestamp`, including permit deadlines (expired on a time-warped chain). The UI now uses chain time everywhere.

---

## Security

Threat-by-threat writeup, invariant design and Slither triage: **[`SECURITY.md`](./SECURITY.md)**. In short: `nonReentrant` on every state-changing entry point, `SafeERC20`, checks-effects-interactions, two-step ownership, and an `emergencyWithdraw` with no reward logic that is never blocked. Documented limits: rebasing tokens are unsupported, the pool count should stay modest, and the owner is trusted (production would use a multisig plus timelock).

---

## The dApp

| | |
|---|---|
| ![History with TVL chart](docs/media/history.png) | ![Mobile dashboard](docs/media/mobile.png) |

- **Read-only mode:** TVL, rates and APRs load from a public RPC with no wallet connected.
- **APR per pool,** shown as a flexible → 90-day range (mock USD prices, labelled as such).
- **Staking:** lock-tier selector, Max buttons, inline validation, permit when possible, toasts linking to the explorer, and a two-step emergency withdraw confirm.
- **History:** from the subgraph when `VITE_SUBGRAPH_URL` is set, otherwise chunked `eth_getLogs`, both through the same grouping code. A TVL-over-time step chart with a colorblind-validated palette, keyboard tooltip and data table.
- **Version-aware:** the frontend detects contract capabilities from the ABI, so the same code runs against the live v1 and v2.
- **Owner-only admin page** to add and reweight pools.

---

## Project structure

```
.github/workflows/
├── contracts.yml        # fmt, build, unit/fuzz/invariant tests, coverage, gas snapshot
└── frontend.yml         # lint, typecheck, unit tests, build · Playwright e2e on Anvil · subgraph build

contracts/
├── src/BeginnerChef.sol # the protocol
├── src/mocks/           # RWD + 4 permit-enabled staking tokens, fee-on-transfer and reentrant tokens
├── test/                # unit + fuzz, Invariant/ (handler-based)
└── script/Deploy.s.sol  # deploys tokens + chef, funds, registers pools (Anvil key on 31337)

subgraph/                # schema.graphql, subgraph.yaml, src/beginner-chef.ts, networks.json

frontend/
├── src/config/          # wagmi config, deployments/<chainId>.json (generated)
├── src/abi/             # generated ABIs (+ the v1 ABI)
├── src/hooks/           # useProtocolData, usePool, useActivity, useTx, useChainTime
├── src/utils/           # contracts + capability detection, apr, locks, tvl
├── src/components/      # Dashboard, PoolCard, HistoryPage, TvlChart, Faucet, Admin, …
├── scripts/sync-deployment.mjs   # broadcast → ABI + addresses
└── e2e/                 # Playwright spec + app launcher

docs/media/              # screenshots
SECURITY.md · LICENSE
```

---

## Local development

Requirements: [Foundry](https://book.getfoundry.sh/getting-started/installation) and Node 20+. Contract dependencies are vendored in `contracts/lib` (no `forge install`).

```bash
# 1. Contracts
cd contracts
forge test                      # unit, fuzz and invariant suites
forge coverage --report summary --no-match-path "test/Invariant/*" --no-match-coverage "(test|script|mocks)"

# 2. Local chain + deployment
anvil --port 8547               # separate terminal
forge script script/Deploy.s.sol --rpc-url http://127.0.0.1:8547 --broadcast   # uses Anvil's dev key

# 3. Frontend against it
cd ../frontend
npm install
npm run sync:anvil              # copies ABI + addresses from the broadcast
VITE_ANVIL_RPC_URL=http://127.0.0.1:8547 npm run dev:anvil

# Tests
npm test                        # Vitest unit tests
npm run test:e2e                # Playwright: starts/reuses Anvil on 8547, deploys, runs the browser tests

# 4. Subgraph
cd ../subgraph && npm install && npm run codegen && npm run build
```

`npm run dev` (no mode) targets Sepolia. Set `VITE_SEPOLIA_RPC_URL` for a private RPC and `VITE_SUBGRAPH_URL` for indexed history (see `frontend/.env.example`).

---

## Deployment

### v1: live on Sepolia (verified)

| Contract | Address |
|---|---|
| BeginnerChef | [`0x389F8290344516f2973E5E5f145537d6b7613086`](https://sepolia.etherscan.io/address/0x389F8290344516f2973E5E5f145537d6b7613086) |
| Reward Token (RWD) | [`0x73cb4331a2851D8CFc24741EcfeE8456DA482DE9`](https://sepolia.etherscan.io/address/0x73cb4331a2851D8CFc24741EcfeE8456DA482DE9) |
| mETH (pool 0) | [`0xa34C789F150E3A8Aa7d9fD2ff9F8B2B9aea5CC0c`](https://sepolia.etherscan.io/address/0xa34C789F150E3A8Aa7d9fD2ff9F8B2B9aea5CC0c) |
| mUSDC (pool 1) | [`0x2C5e38AAd5d722DA0617B6C71a23d13117036836`](https://sepolia.etherscan.io/address/0x2C5e38AAd5d722DA0617B6C71a23d13117036836) |
| mBTC (pool 2) | [`0x9a643400336928038CEd410D12d0C002709Ca147`](https://sepolia.etherscan.io/address/0x9a643400336928038CEd410D12d0C002709Ca147) |
| mSOL (pool 3) | [`0x4B7C5AD87567c712A19f27d9Ed88eA7fdc2E1d75`](https://sepolia.etherscan.io/address/0x4B7C5AD87567c712A19f27d9Ed88eA7fdc2E1d75) |

0.2 RWD/s, funded with 4,000,000 RWD; pools weighted 100 / 75 / 50 / 25 (40 / 30 / 20 / 10%).

### v2: deploy checklist

```bash
cd contracts   # .env: PRIVATE_KEY, SEPOLIA_RPC_URL, ETHERSCAN_API_KEY
forge script script/Deploy.s.sol --rpc-url $SEPOLIA_RPC_URL --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
cd ../frontend && npm run sync:sepolia      # ABI + addresses + deploy block → the dApp switches to v2 features
cd ../subgraph && npm run sync:abi -- 11155111 && npm run build && npm run deploy   # then set VITE_SUBGRAPH_URL
```

Then update the address table above.

---

## Lessons learned

- **An invariant that can't fail proves nothing.** v1's allocation invariant silently measured a zero-length window. Now every invariant has been seen to fail against an injected bug, and the suite asserts its checks actually ran.
- **Use your own bookkeeping, not `balanceOf`.** Anyone can change a contract's token balance; only the contract can change its own counters.
- **Write the failure path first.** "What happens when rewards run out?" turned a trapped-funds bug into an IOU design.
- **Derive tolerances, don't guess them.** A fuzz test failed because my rounding bound was a guess; the correct bound came from the math (`totalShares / 1e18`).
- **The chain's clock is the only clock.** End-to-end tests against a time-warped chain caught UI logic that used `Date.now()` where the contract uses `block.timestamp`.
- **What I'd do next:** a timelock + multisig owner, an external audit-style review, and replacing mock prices with an oracle feed.

---

## License

[MIT](./LICENSE)
