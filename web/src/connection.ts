import { cleartext, createConfig, ZamaSDK } from "@zama-fhe/sdk";
import { bscTestnet as bscTestnetFhe, hardhat } from "@zama-fhe/sdk/chains";
import { ViemProvider, ViemSigner } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  type Address,
  type EIP1193Provider,
} from "viem";
import { bscTestnet, foundry } from "viem/chains";
import { UserMessage } from "./messages";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

/** A wallet installed in this browser, such as MetaMask. */
export type BrowserWallet = { id: string; name: string; provider: EIP1193Provider };

// Wallets introduce themselves when asked (a standard called EIP-6963). Without
// it, two installed wallets would fight over window.ethereum.
let wallets: BrowserWallet[] = [];
const listeners = new Set<() => void>();
addEventListener("eip6963:announceProvider", (event) => {
  const { info, provider } = (event as CustomEvent).detail;
  if (wallets.some((w) => w.id === info.rdns)) return;
  wallets = [...wallets, { id: info.rdns, name: info.name, provider }];
  listeners.forEach((tell) => tell());
});
dispatchEvent(new Event("eip6963:requestProvider"));

export const getWallets = () => wallets;
export function onWalletsChange(tell: () => void) {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

/**
 * Phone browsers can't have a wallet installed. This link opens the page inside
 * the MetaMask app instead. Null on computers, and when a wallet is present.
 */
export const walletAppLink = () =>
  /Android|iPhone|iPad/i.test(navigator.userAgent) && wallets.length === 0 && !window.ethereum
    ? `https://link.metamask.io/dapp/${location.host}${location.pathname}${location.hash}`
    : null;

/** The wallet the user chose. */
let chosen: EIP1193Provider | undefined;
let chosenName = "";
export const walletName = () => chosenName;

/** Hear when the user switches account in their wallet. */
export function onAccountChange(tell: (account: Address | undefined) => void) {
  const provider = chosen;
  const handler = ([account]: readonly Address[]) => tell(account);
  provider?.on("accountsChanged", handler);
  return () => provider?.removeListener("accountsChanged", handler);
}

/** Practice mode uses a pretend blockchain on this computer. See practice.sh. */
export const isPractice = import.meta.env.VITE_PRACTICE === "true";

/** The pretend people in practice mode. These accounts exist on every test chain. */
export const practicePeople: { name: string; role: string; address: Address }[] = [
  { name: "Sari", role: "client", address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" },
  { name: "Budi", role: "freelancer", address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" },
  { name: "Dewi", role: "mediator", address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906" },
  { name: "Citra", role: "outsider", address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC" },
];

// Foundry's copy of Zama's simulator signs with these settings, which differ
// from the SDK's defaults. They come from LibFhevmCleartextConfig.sol.
const practiceFhe = {
  ...hardhat,
  gatewayChainId: 100733346448153,
  verifyingContractAddressDecryption: "0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721",
  verifyingContractAddressInputVerification: "0x6189F6c0c3E40B4a3c72ec86262295D78d845297",
} as const;

const chain = isPractice ? foundry : bscTestnet;
const rpcUrl = isPractice ? "http://127.0.0.1:8545" : "https://bsc-testnet-rpc.publicnode.com";

/** Reads from the blockchain. Works without a wallet. */
export const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });

export const explorerUrl = isPractice ? null : "https://testnet.bscscan.com";

/**
 * Pass requests to the wallet. MetaMask has a bug: after a website adds a new
 * network, it refuses that website's transactions and signatures with error 4100
 * until the user approves the account again. So we ask for that, then retry once.
 * https://github.com/MetaMask/metamask-extension/issues/47773
 */
function askWallet(provider: EIP1193Provider) {
  const request = provider.request as (args: { method: string; params?: unknown }) => Promise<unknown>;
  return custom({
    async request(args: { method: string; params?: unknown }) {
      try {
        return await request(args);
      } catch (error) {
        if ((error as { code?: number }).code !== 4100) throw error;
        await request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
        return request(args);
      }
    },
  });
}

function makeWalletClient(account: Address) {
  const transport = isPractice ? http(rpcUrl) : askWallet(chosen!);
  return createWalletClient({ account, chain, transport });
}

/** Zama's tools: encrypt, and decrypt what you are allowed to see. */
function makeSdk(account: Address) {
  const provider = new ViemProvider({ publicClient });
  const signer = new ViemSigner({ walletClient: makeWalletClient(account) });
  const config = isPractice
    ? createConfig({
        chains: [practiceFhe],
        provider,
        signer,
        relayers: { [practiceFhe.id]: cleartext() },
      })
    : createConfig({
        chains: [{ ...bscTestnetFhe, network: rpcUrl }],
        provider,
        signer,
        relayers: { [bscTestnetFhe.id]: web() },
      });
  return new ZamaSDK(config);
}

export type Session = {
  account: Address;
  wallet: ReturnType<typeof makeWalletClient>;
  sdk: ZamaSDK;
};

export const makeSession = (account: Address): Session => ({
  account,
  wallet: makeWalletClient(account),
  sdk: makeSdk(account),
});

/** Ask the browser wallet to connect and switch to BNB testnet. */
export async function connectWallet(wallet?: BrowserWallet): Promise<Address> {
  // Older wallets don't introduce themselves, so fall back to window.ethereum.
  chosen = wallet?.provider ?? window.ethereum;
  chosenName = wallet?.name ?? "";
  if (!chosen) throw new Error("NO_WALLET");
  const [account] = await chosen.request({ method: "eth_requestAccounts" });
  if (!account) throw new Error("NO_WALLET");
  await ensureNetwork(account);
  return account;
}

/** Before each transaction: is the wallet still on this account and on BNB testnet? */
export async function ensureNetwork(account: Address) {
  if (isPractice) return;
  // If the wallet has forgotten this website, this asks for permission again.
  const [current] = await chosen!.request({ method: "eth_requestAccounts" });
  if (current?.toLowerCase() !== account.toLowerCase()) {
    throw new UserMessage(
      `Your wallet is using a different account (${current?.slice(0, 6)}…${current?.slice(-4)}). Click "Change wallet" at the top and connect again.`,
    );
  }
  const wallet = makeWalletClient(account);
  if ((await wallet.getChainId()) === chain.id) return;
  try {
    await wallet.switchChain({ id: chain.id });
  } catch (error) {
    if ((error as { code?: number }).code === 4001) throw error; // the user said no
    await wallet.addChain({ chain });
    await wallet.switchChain({ id: chain.id });
  }
}
