import { useState } from "react";
import { waitForTransactionReceipt, writeContract, type WriteContractParameters } from "wagmi/actions";
import { useQueryClient } from "@tanstack/react-query";
import { BaseError, UserRejectedRequestError, type Abi, type ContractFunctionArgs, type ContractFunctionName } from "viem";
import { config } from "../config/wagmi";
import { toast } from "sonner";
import { CHAIN, txUrl } from "../utils/contracts";

interface TxMessages {
  pending: string;
  success: string;
}

/** Turns a viem error into one short, human-readable line. */
export function errorMessage(err: unknown): string {
  if (err instanceof BaseError) {
    if (err.walk((e) => e instanceof UserRejectedRequestError)) return "Transaction rejected in wallet";
    return err.shortMessage;
  }
  return err instanceof Error ? err.message : "Unknown error";
}

/**
 * Shared transaction flow for every write in the app:
 *   wallet prompt → toast "pending" (with an Etherscan link) → wait for 1 confirmation
 *   → toast success/failure → refetch all on-chain reads so the UI updates immediately.
 */
export function useTx() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  // Generic over the ABI: `functionName` must exist in the ABI and `args` must match its inputs,
  // so a typo like "depositt" or a string where a uint256 belongs is a compile error.
  async function send<
    const abi extends Abi,
    fn extends ContractFunctionName<abi, "nonpayable" | "payable">,
    args extends ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
  >(params: WriteContractParameters<abi, fn, args, typeof config>, msgs: TxMessages): Promise<boolean> {
    setBusy(true);
    const id = toast.loading("Confirm in your wallet…");
    try {
      // TS can't relate the generic params to writeContract's own generics inside this body,
      // so it is widened here. Callers are still fully checked by the signature above.
      const hash = await writeContract(config, params as unknown as WriteContractParameters<Abi, string, readonly unknown[], typeof config>);
      const url = txUrl(hash); // null on a local chain (no block explorer)
      toast.loading(msgs.pending, {
        id,
        action: url ? { label: "View", onClick: () => window.open(url, "_blank", "noopener") } : undefined,
      });

      const receipt = await waitForTransactionReceipt(config, { hash, chainId: CHAIN.id });
      if (receipt.status !== "success") throw new Error("Transaction reverted");

      toast.success(msgs.success, {
        id,
        action: url ? { label: "Explorer", onClick: () => window.open(url, "_blank", "noopener") } : undefined,
      });
      await queryClient.invalidateQueries(); // refresh balances, rewards, history
      return true;
    } catch (err) {
      toast.error(errorMessage(err), { id });
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { send, busy };
}
