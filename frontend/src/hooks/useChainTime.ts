import { useState } from "react";
import { useBlock } from "wagmi";
import { CHAIN } from "../utils/contracts";

/**
 * "Now" as the contract sees it: the latest block's timestamp, refreshed every 5 s.
 *
 * Locks and the emission end are enforced with block.timestamp, so countdowns must use it too.
 * The browser clock can disagree: a local chain may have been time-warped, and testnet
 * timestamps drift. Until the first block arrives, the wall clock stands in.
 */
export function useChainTime(): number {
  const [fallback] = useState(() => Math.floor(Date.now() / 1000));
  const { data } = useBlock({ chainId: CHAIN.id, query: { refetchInterval: 5_000 } });
  return data ? Number(data.timestamp) : fallback;
}
