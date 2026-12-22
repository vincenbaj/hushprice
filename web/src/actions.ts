import { DecryptionFailedError } from "@zama-fhe/sdk";
import {
  encodeAbiParameters,
  encodeFunctionData,
  parseAbiParameters,
  parseEventLogs,
  zeroHash,
  type Address,
  type ContractFunctionReturnType,
  type Hex,
} from "viem";
import { ensureNetwork, publicClient, type Session } from "./connection";
import { abi, contractAddress, dollarAbi, FREE_DOLLARS, Status, tokenAbi } from "./contract";
import { UserMessage } from "./messages";

const app = contractAddress!;
const contract = { address: app, abi } as const;

/** The token counts in millionths of a dollar. */
const UNIT = 1_000_000;

export type Deal = ContractFunctionReturnType<typeof abi, "view", "getDeal">;
type Progress = (text: string) => void;

// --- Reading. Free, and works without a wallet. ---

let token: Promise<Address> | undefined;
const getToken = () => (token ??= publicClient.readContract({ ...contract, functionName: "token" }));

export const readDeal = (id: bigint): Promise<Deal> =>
  publicClient.readContract({ ...contract, functionName: "getDeal", args: [id] });

/** The blockchain's clock, in seconds. Deadlines follow this, not your device. */
export const readClock = async () => Number((await publicClient.getBlock()).timestamp);

/** Someone's deals, newest first. */
export async function readDealsOf(person: Address) {
  const ids = await publicClient.readContract({ ...contract, functionName: "dealsOf", args: [person] });
  return Promise.all([...ids].reverse().map(async (id) => ({ id, deal: await readDeal(id) })));
}

/** Decrypt an amount this person is allowed to see. Needs a free wallet signature. */
export async function decrypt(session: Session, encrypted: Hex, holder: Address = app): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    try {
      const values = await session.sdk.decryption.decryptValues([
        { encryptedValue: encrypted, contractAddress: holder },
      ]);
      return Number(values[encrypted]) / UNIT;
    } catch (error) {
      // The signature carries this device's time. If that is slightly ahead of the
      // newest block, it is refused as "from the future", so wait and try again.
      // The signature is saved, so the wallet doesn't ask a second time.
      if (attempt === 4 || !(error instanceof DecryptionFailedError)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
  }
}

/** How many encrypted test dollars this person has. Only they can find out. */
export async function readBalance(session: Session): Promise<number> {
  const address = await getToken();
  const encrypted = await publicClient.readContract({
    address,
    abi: tokenAbi,
    functionName: "confidentialBalanceOf",
    args: [session.account],
  });
  return encrypted === zeroHash ? 0 : decrypt(session, encrypted, address);
}

// --- Transactions ---

/** Encrypt an amount on this device. Only this person can use it, and only in `forContract`. */
async function encrypt(session: Session, dollars: number, forContract: Address) {
  const { encryptedValues, inputProof } = await session.sdk.encrypt({
    values: [{ value: BigInt(dollars) * BigInt(UNIT), type: "euint64" }],
    contractAddress: forContract,
    userAddress: session.account,
  });
  return [encryptedValues[0]!, inputProof] as const;
}

/** Send a transaction the contract has already agreed to, and wait for it. */
async function send(session: Session, to: Address, data: Hex, progress: Progress, step = "") {
  // Work on encrypted numbers can cost slightly more than estimated, and a
  // transaction that runs out of gas fails. Unused gas is not charged.
  // Some wallets can't work out the fee on a test network and then refuse to
  // continue, so we suggest the network's current price.
  const [estimate, gasPrice] = await Promise.all([
    publicClient.estimateGas({ account: session.account, to, data }),
    publicClient.getGasPrice(),
  ]);
  progress(`Confirm in your wallet${step}…`);
  const hash = await session.wallet.sendTransaction({ to, data, gas: (estimate * 13n) / 10n, gasPrice });
  progress(`Waiting for the blockchain to confirm${step}…`);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction failed. Please try again.");
  return receipt;
}

/** Create free test dollars, then encrypt them. Three transactions. */
export async function getTestDollars(session: Session, progress: Progress) {
  await ensureNetwork(session.account);
  const confidential = await getToken();
  const dollar = await publicClient.readContract({
    address: confidential,
    abi: tokenAbi,
    functionName: "underlying",
  });
  const me = session.account;
  const amount = BigInt(FREE_DOLLARS) * BigInt(UNIT);
  const mint = encodeFunctionData({ abi: dollarAbi, functionName: "mint", args: [me, amount] });
  const approve = encodeFunctionData({ abi: dollarAbi, functionName: "approve", args: [confidential, amount] });
  const wrap = encodeFunctionData({ abi: tokenAbi, functionName: "wrap", args: [me, amount] });
  await send(session, dollar, mint, progress, " (1 of 3: create)");
  await send(session, dollar, approve, progress, " (2 of 3: allow)");
  await send(session, confidential, wrap, progress, " (3 of 3: encrypt)");
}

export type NewDeal = { freelancer: Address; mediator: Address; title: string; workDays: number; budget: number };

/** Lock the budget and open the deal, in one transaction. */
export async function openDeal(session: Session, deal: NewDeal, progress: Progress): Promise<bigint> {
  await ensureNetwork(session.account);

  // The token can't say "you don't have enough", because that would reveal
  // something about your balance. It would just lock $0. So we check first.
  progress("Checking your balance. Your wallet may ask for a free signature…");
  const balance = await readBalance(session);
  if (deal.budget > balance) {
    throw new UserMessage(
      `You have $${balance.toLocaleString("en-US")} in test dollars, so you can't lock $${deal.budget.toLocaleString("en-US")}.`,
    );
  }

  progress("Encrypting your budget on this device…");
  const confidential = await getToken();
  const [budget, proof] = await encrypt(session, deal.budget, confidential);
  const details = encodeAbiParameters(parseAbiParameters("address, address, string, uint16"), [
    deal.freelancer,
    deal.mediator,
    deal.title,
    deal.workDays,
  ]);
  // Ask first, so problems show up before the wallet opens.
  const call = {
    abi: [...tokenAbi, ...abi], // so errors from either contract are understood
    functionName: "confidentialTransferAndCall",
    args: [app, budget, proof, details],
  } as const;
  await publicClient.simulateContract({ ...call, address: confidential, account: session.account });
  const receipt = await send(session, confidential, encodeFunctionData(call), progress);
  return parseEventLogs({ abi, eventName: "DealOpened", logs: receipt.logs })[0]!.args.id;
}

export async function answerDeal(session: Session, id: bigint, price: number, progress: Progress) {
  await ensureNetwork(session.account);
  progress("Encrypting your price on this device…");
  const [ask, proof] = await encrypt(session, price, app);
  const call = { abi, functionName: "answer", args: [id, ask, proof] } as const;
  await publicClient.simulateContract({ ...call, address: app, account: session.account });
  await send(session, app, encodeFunctionData(call), progress);
}

/** What the mediator can decide, and the status that stands for it in the contract. */
const decisions = { decidePay: Status.Paid, decideReturn: Status.Returned, decideSplit: Status.Split } as const;

export type Decision = keyof typeof decisions;
export type Step = "cancel" | "markDelivered" | "dispute" | "contest" | "pay" | "giveBack" | "split" | Decision;

/** The steps that need no number: they only move a deal along. */
export async function takeStep(session: Session, id: bigint, step: Step, progress: Progress) {
  await ensureNetwork(session.account);
  const from = { address: app, account: session.account } as const;
  let data: Hex;
  if (step === "decidePay" || step === "decideReturn" || step === "decideSplit") {
    const call = { abi, functionName: "decide", args: [id, decisions[step]] } as const;
    await publicClient.simulateContract({ ...call, ...from });
    data = encodeFunctionData(call);
  } else {
    const call = { abi, functionName: step, args: [id] } as const;
    await publicClient.simulateContract({ ...call, ...from });
    data = encodeFunctionData(call);
  }
  await send(session, app, data, progress);
}
