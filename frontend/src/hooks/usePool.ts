import { useState, useEffect, useCallback } from "react";
import { BrowserProvider, parseUnits, formatUnits } from "ethers";
import { toast } from "sonner";
import { getChefContract, getERC20Contract, CHEF_ADDRESS } from "../utils/contracts";

interface UsePoolProps {
  provider: BrowserProvider | null;
  pid: number;
  address: string;
  totalAllocPoint: number;
  symbol: string;
}

export function usePool({ provider, pid, address, totalAllocPoint, symbol }: UsePoolProps) {
  const [stakeAmount, setStakeAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [staked, setStaked] = useState("0");
  const [pending, setPending] = useState("0");
  const [allowance, setAllowance] = useState("0");
  const [balance, setBalance] = useState("0");
  const [poolShare, setPoolShare] = useState("0");
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    if (!provider) return;
    try {
      const signer = await provider.getSigner();
      const userAddr = await signer.getAddress();

      const chef = await getChefContract(provider);
      const token = await getERC20Contract(address, provider);

      const [userInfo, pRewards, bal, allow, poolInfo] = await Promise.all([
        chef.userInfo(pid, userAddr),
        chef.pendingRewards(pid, userAddr),
        token.balanceOf(userAddr),
        token.allowance(userAddr, CHEF_ADDRESS),
        chef.poolInfo(pid),
      ]);

      setStaked(formatUnits(userInfo[0]));
      setPending(formatUnits(pRewards));
      setBalance(formatUnits(bal));
      setAllowance(formatUnits(allow));

      if (totalAllocPoint > 0) {
        setPoolShare(((Number(poolInfo[1]) / totalAllocPoint) * 100).toFixed(1));
      }
    } catch (err) {
      console.error("Error loading pool data", err);
    }
  }, [provider, pid, address, totalAllocPoint]);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 5000);
    return () => clearInterval(interval);
  }, [loadData]);

  const executeTx = async (
    txFn: (prov: BrowserProvider) => Promise<any>,
    loadingMsg: string,
    successMsg: string,
    errorMsg: string,
    onSuccess?: () => void
  ) => {
    if (!provider) return;
    setLoading(true);
    try {
      const tx = await txFn(provider);
      await toast.promise(tx.wait(), {
        loading: loadingMsg,
        success: successMsg,
        error: errorMsg,
      });
      if (onSuccess) onSuccess();
      await loadData();
    } catch (err) {
      console.error(err);
      toast.error(errorMsg);
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = () => {
    executeTx(
      async (prov) => {
        const token = await getERC20Contract(address, prov);
        return token.approve(CHEF_ADDRESS, parseUnits(stakeAmount || "0"));
      },
      "Approving...",
      "Approved",
      "Approval failed"
    );
  };

  const handleStake = () => {
    if (!stakeAmount || Number(stakeAmount) <= 0) return;
    executeTx(
      async (prov) => {
        const chef = await getChefContract(prov);
        return chef.deposit(pid, parseUnits(stakeAmount));
      },
      "Staking...",
      `Staked ${stakeAmount} ${symbol}`,
      "Stake failed",
      () => setStakeAmount("")
    );
  };

  const handleWithdraw = () => {
    if (!withdrawAmount || Number(withdrawAmount) <= 0) return;
    if (Number(withdrawAmount) > Number(staked)) {
      toast.error("Exceeds staked balance");
      return;
    }
    executeTx(
      async (prov) => {
        const chef = await getChefContract(prov);
        return chef.withdraw(pid, parseUnits(withdrawAmount));
      },
      "Withdrawing...",
      `Withdrew ${withdrawAmount} ${symbol}`,
      "Withdraw failed",
      () => setWithdrawAmount("")
    );
  };

  const handleClaim = () => {
    executeTx(
      async (prov) => {
        const chef = await getChefContract(prov);
        return chef.withdraw(pid, 0);
      },
      "Claiming rewards...",
      "Rewards claimed",
      "Claim failed"
    );
  };

  const handleEmergencyWithdraw = () => {
    if (!window.confirm("Are you sure? Emergency Withdraw will forfeit all your pending rewards.")) return;
    executeTx(
      async (prov) => {
        const chef = await getChefContract(prov);
        return chef.emergencyWithdraw(pid);
      },
      "Emergency withdrawing...",
      "Emergency Withdrawn",
      "Emergency Withdraw failed"
    );
  };

  const needsApproval = Number(stakeAmount) > Number(allowance);

  return {
    stakeAmount,
    setStakeAmount,
    withdrawAmount,
    setWithdrawAmount,
    staked,
    pending,
    balance,
    poolShare,
    loading,
    needsApproval,
    handleApprove,
    handleStake,
    handleWithdraw,
    handleClaim,
    handleEmergencyWithdraw
  };
}
