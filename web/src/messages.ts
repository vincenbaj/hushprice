import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

const contractErrors: Record<string, string> = {
  BadFreelancer: "Enter the freelancer's wallet address, not your own.",
  BadMediator: "Enter the wallet address of someone who is neither you nor the freelancer.",
  BadTitle: "Enter a shorter title.",
  NoSuchDeal: "This deal doesn't exist. Check the link.",
  OnlyClient: "Only the client can do this.",
  OnlyInvitedFreelancer: "Only the invited freelancer can answer this deal.",
  OnlyMediator: "Only this deal's mediator can decide.",
  BadWorkDays: "Choose from 1 to 365 days.",
  NotPossibleNow: "That isn't possible at this stage of the deal. Reload the page to see where it stands.",
};

/** An error whose text is already written for the user. */
export class UserMessage extends Error {}

/** Turn a technical error into something a person can act on. */
export function explain(error: unknown): string {
  if (error instanceof UserMessage) return error.message;
  // Errors can be wrapped in other errors, so look through all of them.
  for (let e = error as any, depth = 0; e && depth < 10; e = e.cause, depth++) {
    if (e instanceof UserRejectedRequestError || e.code === 4001 || e.code === "SIGNING_REJECTED") {
      return "You cancelled the request in your wallet. Nothing was sent.";
    }
    if (e instanceof ContractFunctionRevertedError && e.data) {
      return contractErrors[e.data.errorName] ?? `The contract refused this: ${e.data.errorName}.`;
    }
    if (e.message === "NO_WALLET") {
      return "No wallet found in this browser. Install MetaMask, then reload this page.";
    }
    if (e.code === 4100) {
      return 'Your wallet hasn\'t allowed this account here. Click "Change wallet" at the top and connect again.';
    }
    if (/dynamically imported module|Importing a module script failed/i.test(e.message ?? "")) {
      return "Part of this website didn't load. Check your internet connection, reload the page, and try again.";
    }
    if (/insufficient funds/i.test(e.message ?? "")) {
      return "This wallet needs a little test BNB to pay the network fee. The home page has a link to get some free.";
    }
  }
  console.error(error);
  const detail = error instanceof BaseError ? error.shortMessage : (error as Error)?.message;
  return `Something went wrong. ${detail ?? "Try again in a moment."}`;
}
