import { Address, BigInt, ethereum } from "@graphprotocol/graph-ts";
import {
  BeginnerChef,
  Deposit,
  EmergencyWithdraw,
  Funded,
  Harvest,
  Kicked,
  Locked,
  PoolAdded,
  PoolSet,
  RewardPerSecondUpdated,
  Withdraw,
} from "../generated/BeginnerChef/BeginnerChef";
import { Action, Pool, PoolDayData, Position, Protocol, User } from "../generated/schema";

const ZERO = BigInt.zero();
const SECONDS_PER_DAY = 86400;

// ---------------------------------------------------------------------------
// Loaders: get an entity, creating it with zeroed fields the first time.
// ---------------------------------------------------------------------------

function loadProtocol(chef: Address): Protocol {
  let p = Protocol.load(chef);
  if (p == null) {
    p = new Protocol(chef);
    p.poolCount = 0;
    p.userCount = 0;
    // The constructor sets the rate without an event, so read it once from the contract.
    const rate = BeginnerChef.bind(chef).try_rewardPerSecond();
    p.rewardPerSecond = rate.reverted ? ZERO : rate.value;
    p.totalAllocPoint = ZERO;
    p.totalFunded = ZERO;
    p.totalRewardsPaid = ZERO;
  }
  return p;
}

function loadUser(address: Address, event: ethereum.Event): User {
  let u = User.load(address);
  if (u == null) {
    u = new User(address);
    u.totalRewardsPaid = ZERO;
    u.firstSeen = event.block.timestamp;
    u.save();

    const protocol = loadProtocol(event.address);
    protocol.userCount += 1;
    protocol.save();
  }
  return u;
}

function loadPosition(pid: BigInt, user: Address): Position {
  const id = pid.toString() + "-" + user.toHexString();
  let pos = Position.load(id);
  if (pos == null) {
    pos = new Position(id);
    pos.user = user;
    pos.pool = pid.toString();
    pos.staked = ZERO;
    pos.lockTier = 0;
    pos.lockEnd = ZERO;
    pos.rewardsPaid = ZERO;
  }
  return pos;
}

function loadDay(pool: Pool, timestamp: BigInt): PoolDayData {
  const dayIndex = timestamp.toI32() / SECONDS_PER_DAY;
  const id = pool.id + "-" + dayIndex.toString();
  let day = PoolDayData.load(id);
  if (day == null) {
    day = new PoolDayData(id);
    day.pool = pool.id;
    day.date = dayIndex * SECONDS_PER_DAY;
    day.totalStaked = pool.totalStaked;
    day.deposited = ZERO;
    day.withdrawn = ZERO;
    day.rewardsPaid = ZERO;
    day.actionCount = 0;
  }
  return day;
}

/** Immutable record of one event. Returns it unsaved so callers can fill type-specific fields. */
function newAction(event: ethereum.Event, type: string, user: Address, pid: BigInt, amount: BigInt): Action {
  const a = new Action(event.transaction.hash.concatI32(event.logIndex.toI32()));
  a.type = type;
  a.user = user;
  a.pool = pid.toString();
  a.amount = amount;
  a.timestamp = event.block.timestamp;
  a.blockNumber = event.block.number;
  a.txHash = event.transaction.hash;
  a.logIndex = event.logIndex;
  return a;
}

/** Shared bookkeeping for every event that moves principal: deposits add, withdrawals subtract. */
function moveStake(event: ethereum.Event, type: string, userAddr: Address, pid: BigInt, amount: BigInt, isDeposit: boolean): void {
  loadUser(userAddr, event);

  const pool = Pool.load(pid.toString());
  if (pool == null) return; // cannot happen: the contract reverts on an invalid pid

  const pos = loadPosition(pid, userAddr);
  if (isDeposit) {
    pool.totalStaked = pool.totalStaked.plus(amount);
    pos.staked = pos.staked.plus(amount);
  } else {
    pool.totalStaked = pool.totalStaked.minus(amount);
    pos.staked = pos.staked.minus(amount);
  }
  if (type == "EmergencyWithdraw") {
    // The contract deletes the whole UserInfo, lock included.
    pos.lockTier = 0;
    pos.lockEnd = ZERO;
  }
  pool.save();
  pos.save();

  const day = loadDay(pool, event.block.timestamp);
  if (isDeposit) day.deposited = day.deposited.plus(amount);
  else day.withdrawn = day.withdrawn.plus(amount);
  day.totalStaked = pool.totalStaked;
  day.actionCount += 1;
  day.save();

  newAction(event, type, userAddr, pid, amount).save();
}

// ---------------------------------------------------------------------------
// Admin events
// ---------------------------------------------------------------------------

export function handlePoolAdded(event: PoolAdded): void {
  const pool = new Pool(event.params.pid.toString());
  pool.pid = event.params.pid.toI32();
  pool.stakedToken = event.params.stakedToken;
  pool.allocPoint = event.params.allocPoint;
  pool.totalStaked = ZERO;
  pool.rewardsPaid = ZERO;
  pool.createdAt = event.block.timestamp;
  pool.save();

  const protocol = loadProtocol(event.address);
  protocol.poolCount += 1;
  protocol.totalAllocPoint = protocol.totalAllocPoint.plus(event.params.allocPoint);
  protocol.save();
}

export function handlePoolSet(event: PoolSet): void {
  const pool = Pool.load(event.params.pid.toString());
  if (pool == null) return;
  pool.allocPoint = event.params.newAllocPoint;
  pool.save();

  const protocol = loadProtocol(event.address);
  protocol.totalAllocPoint = protocol.totalAllocPoint.minus(event.params.oldAllocPoint).plus(event.params.newAllocPoint);
  protocol.save();
}

export function handleRewardPerSecondUpdated(event: RewardPerSecondUpdated): void {
  const protocol = loadProtocol(event.address);
  protocol.rewardPerSecond = event.params.newRate;
  protocol.save();
}

export function handleFunded(event: Funded): void {
  const protocol = loadProtocol(event.address);
  protocol.totalFunded = protocol.totalFunded.plus(event.params.amount);
  protocol.save();
}

// ---------------------------------------------------------------------------
// User events
// ---------------------------------------------------------------------------

export function handleDeposit(event: Deposit): void {
  moveStake(event, "Deposit", event.params.user, event.params.pid, event.params.amount, true);
}

export function handleWithdraw(event: Withdraw): void {
  moveStake(event, "Withdraw", event.params.user, event.params.pid, event.params.amount, false);
}

export function handleEmergencyWithdraw(event: EmergencyWithdraw): void {
  moveStake(event, "EmergencyWithdraw", event.params.user, event.params.pid, event.params.amount, false);
}

export function handleHarvest(event: Harvest): void {
  const paid = event.params.paid;
  const user = loadUser(event.params.user, event);
  user.totalRewardsPaid = user.totalRewardsPaid.plus(paid);
  user.save();

  const pool = Pool.load(event.params.pid.toString());
  if (pool == null) return;
  pool.rewardsPaid = pool.rewardsPaid.plus(paid);
  pool.save();

  const pos = loadPosition(event.params.pid, event.params.user);
  pos.rewardsPaid = pos.rewardsPaid.plus(paid);
  pos.save();

  const day = loadDay(pool, event.block.timestamp);
  day.rewardsPaid = day.rewardsPaid.plus(paid);
  day.actionCount += 1;
  day.save();

  const protocol = loadProtocol(event.address);
  protocol.totalRewardsPaid = protocol.totalRewardsPaid.plus(paid);
  protocol.save();

  const action = newAction(event, "Harvest", event.params.user, event.params.pid, paid);
  action.stillOwed = event.params.stillOwed;
  action.save();
}

export function handleLocked(event: Locked): void {
  loadUser(event.params.user, event);
  const pos = loadPosition(event.params.pid, event.params.user);
  pos.lockTier = event.params.tier.toI32();
  pos.lockEnd = event.params.lockEnd;
  pos.save();

  const action = newAction(event, "Locked", event.params.user, event.params.pid, ZERO);
  action.lockTier = event.params.tier.toI32();
  action.lockEnd = event.params.lockEnd;
  action.save();
}

export function handleKicked(event: Kicked): void {
  const pos = loadPosition(event.params.pid, event.params.user);
  pos.lockTier = 0;
  pos.save();

  newAction(event, "Kicked", event.params.user, event.params.pid, ZERO).save();
}
