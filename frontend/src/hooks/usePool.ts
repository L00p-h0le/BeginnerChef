import { useState } from "react";
import { useConnection } from "wagmi";
import { readContracts, signTypedData } from "wagmi/actions";
import { formatUnits, parseSignature, parseUnits, type Address } from "viem";
import { toast } from "sonner";
import { config } from "../config/wagmi";
import { CHAIN, CHEF_ADDRESS, FEATURES, chefContract, tokenContract } from "../utils/contracts";
import type { PoolData } from "./useProtocolData";
import { errorMessage, useTx } from "./useTx";
import { formatDuration, lockRemaining } from "../utils/locks";
import { useChainTime } from "./useChainTime";

/**
 * Signs an EIP-2612 permit: an off-chain, gas-free signature that lets the chef spend `value`
 * tokens. It replaces the separate approve() transaction.
 */
async function signPermit(token: Address, owner: Address, value: bigint, chainNow: number) {
  const [name, nonce] = await readContracts(config, {
    contracts: [
      { ...tokenContract(token), functionName: "name" },
      { ...tokenContract(token), functionName: "nonces", args: [owner] },
    ],
    allowFailure: false,
  });
  // Valid for 20 minutes of CHAIN time: the token checks block.timestamp, which can run ahead of the
  // browser clock (warped local chains, drifting testnets), and an expired permit just reverts.
  const deadline = BigInt(chainNow + 20 * 60);

  const signature = await signTypedData(config, {
    // EIP-712 domain: binds the signature to this token on this chain (no cross-chain replay)
    domain: { name, version: "1", chainId: CHAIN.id, verifyingContract: token },
    types: {
      Permit: [
        { name: "owner", type: "address" },
        { name: "spender", type: "address" },
        { name: "value", type: "uint256" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
    },
    primaryType: "Permit",
    message: { owner, spender: CHEF_ADDRESS, value, nonce, deadline },
  });
  const { r, s, v, yParity } = parseSignature(signature);
  return { deadline, r, s, v: Number(v ?? BigInt(yParity + 27)) };
}

/** "1.5" → 1500000000000000000n; empty, invalid or negative input → null. */
export function parseAmount(value: string): bigint | null {
  if (!value.trim()) return null;
  try {
    const v = parseUnits(value.trim(), 18);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

/**
 * Form state + write actions for one pool. Reads come from useProtocolData (passed in as `pool`),
 * so this hook does no polling of its own.
 */
export function usePool(pool: PoolData) {
  const { send, busy } = useTx();
  const { address } = useConnection();
  const [signing, setSigning] = useState(false);
  const [stakeAmount, setStakeAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [selectedTier, setTier] = useState<number | null>(null); // null = keep current tier
  const now = useChainTime(); // the contract checks locks against block.timestamp, so we do too

  const user = pool.user;
  const stakeWei = parseAmount(stakeAmount);
  const withdrawWei = parseAmount(withdrawAmount);
  const pid = BigInt(pool.pid);

  const stakeError =
    stakeWei !== null && user && stakeWei > user.walletBalance ? "Exceeds wallet balance" : null;
  // ---- locks ----
  const lockSecondsLeft = user ? lockRemaining(user.lockEnd, now) : 0;
  const isLocked = lockSecondsLeft > 0;
  // While locked you can keep or raise the tier, never lower it (the contract reverts LockDowngrade).
  const minTier = isLocked && user ? user.lockTier : 0;
  const tier = Math.max(selectedTier ?? minTier, minTier);
  // depositLocked() when the user picks a tier (or keeps a lock). A plain deposit into a locked position
  // would also restart the lock, so we always call depositLocked to make that explicit.
  const usesLock = FEATURES.locks && (tier > 0 || isLocked);

  const withdrawError =
    withdrawWei !== null && user && withdrawWei > user.staked
      ? "Exceeds staked amount"
      : withdrawWei !== null && isLocked
        ? `Locked for ${formatDuration(lockSecondsLeft)}`
        : null;
  const lacksAllowance = stakeWei !== null && !!user && stakeWei > user.allowance;
  // Permit covers a missing allowance for plain deposits. There is no depositLockedWithPermit,
  // so locked deposits still need an approve transaction first.
  const usesPermit = lacksAllowance && FEATURES.permit && !usesLock;
  const needsApproval = lacksAllowance && !usesPermit;
  // Lock an existing stake (or upgrade its tier) without adding tokens: depositLocked(pid, 0, tier).
  const canLockOnly =
    FEATURES.locks && stakeWei === null && !!user && user.staked > 0n && tier > 0 && (tier > user.lockTier || !isLocked);

  const approve = () =>
    stakeWei &&
    send(
      { ...tokenContract(pool.address), functionName: "approve", args: [CHEF_ADDRESS, stakeWei] },
      { pending: `Approving ${pool.symbol}…`, success: `${pool.symbol} approved` },
    );

  const stake = async () => {
    if (!stakeWei || stakeError) return;
    const msgs = { pending: `Staking ${stakeAmount} ${pool.symbol}…`, success: `Staked ${stakeAmount} ${pool.symbol}` };

    let ok: boolean;
    if (usesLock) {
      ok = await send({ ...chefContract, functionName: "depositLocked", args: [pid, stakeWei, BigInt(tier)] }, msgs);
    } else if (usesPermit && address) {
      // One signature (free) + one transaction, instead of approve tx + deposit tx.
      let permit;
      try {
        setSigning(true);
        permit = await signPermit(pool.address, address, stakeWei, now);
      } catch (err) {
        toast.error(errorMessage(err));
        return;
      } finally {
        setSigning(false);
      }
      ok = await send(
        {
          ...chefContract,
          functionName: "depositWithPermit",
          args: [pid, stakeWei, permit.deadline, permit.v, permit.r, permit.s],
        },
        msgs,
      );
    } else {
      ok = await send({ ...chefContract, functionName: "deposit", args: [pid, stakeWei] }, msgs);
    }
    if (ok) {
      setStakeAmount("");
      setTier(null);
    }
  };

  const lockOnly = async () => {
    if (!canLockOnly) return;
    const ok = await send(
      { ...chefContract, functionName: "depositLocked", args: [pid, 0n, BigInt(tier)] },
      { pending: "Locking stake…", success: "Stake locked" },
    );
    if (ok) setTier(null);
  };

  const withdraw = async () => {
    if (!withdrawWei || withdrawError) return;
    const ok = await send(
      { ...chefContract, functionName: "withdraw", args: [pid, withdrawWei] },
      { pending: `Withdrawing ${withdrawAmount} ${pool.symbol}…`, success: `Withdrew ${withdrawAmount} ${pool.symbol}` },
    );
    if (ok) setWithdrawAmount("");
  };

  // v2 has harvest(); on v1, withdraw(pid, 0) does the same: pays rewards, moves no principal.
  const claim = () =>
    FEATURES.harvest
      ? send({ ...chefContract, functionName: "harvest", args: [pid] }, { pending: "Claiming rewards…", success: "Rewards claimed" })
      : send({ ...chefContract, functionName: "withdraw", args: [pid, 0n] }, { pending: "Claiming rewards…", success: "Rewards claimed" });

  const emergencyWithdraw = () =>
    send(
      { ...chefContract, functionName: "emergencyWithdraw", args: [pid] },
      { pending: "Emergency withdrawing…", success: "Principal returned (rewards forfeited)" },
    );

  return {
    busy: busy || signing,
    usesPermit,
    tier,
    minTier,
    setTier,
    isLocked,
    lockSecondsLeft,
    canLockOnly,
    lockOnly,
    stakeAmount,
    setStakeAmount,
    withdrawAmount,
    setWithdrawAmount,
    setMaxStake: () => user && setStakeAmount(formatUnits(user.walletBalance, 18)),
    setMaxWithdraw: () => user && setWithdrawAmount(formatUnits(user.staked, 18)),
    stakeError,
    withdrawError,
    needsApproval,
    canStake: stakeWei !== null && !stakeError,
    canWithdraw: withdrawWei !== null && !withdrawError,
    approve,
    stake,
    withdraw,
    claim,
    emergencyWithdraw,
  };
}
