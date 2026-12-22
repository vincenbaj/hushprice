import { isAddress, parseAbi, type Address } from "viem";

const configured = import.meta.env.VITE_CONTRACT_ADDRESS?.trim() ?? "";

/** Your deployed contract, or null if none has been set yet. */
export const contractAddress: Address | null = isAddress(configured) ? configured : null;

/** BNB Chain's own list of places that give free test BNB. */
export const faucetUrl = "https://docs.bnbchain.org/bnb-smart-chain/developers/faucet/";
export const codeUrl = "https://github.com/vincenbaj/hushprice";

/** A finished deal that visitors can look at. It exists only in this one contract. */
export const exampleDeal =
  contractAddress?.toLowerCase() === "0x00696b5a9a7867ca431c1724a73647b6e8951ae8" ? 0 : null;

/** The parts of PriceMatch.sol the website uses. Encrypted numbers are bytes32. */
export const abi = parseAbi([
  "struct Deal { address client; address freelancer; address mediator; uint8 status; uint16 workDays; uint64 deadline; string title; bytes32 budget; bytes32 ask; bytes32 price; }",
  "function answer(uint256 id, bytes32 encryptedAsk, bytes proof)",
  "function cancel(uint256 id)",
  "function markDelivered(uint256 id)",
  "function dispute(uint256 id)",
  "function contest(uint256 id)",
  "function pay(uint256 id)",
  "function giveBack(uint256 id)",
  "function decide(uint256 id, uint8 outcome)",
  "function split(uint256 id)",
  "function getDeal(uint256 id) view returns (Deal)",
  "function dealsOf(address person) view returns (uint256[])",
  "function token() view returns (address)",
  "event DealOpened(uint256 indexed id, address indexed client, address indexed freelancer)",
  "error BadFreelancer()",
  "error BadMediator()",
  "error BadTitle()",
  "error BadWorkDays()",
  "error NoSuchDeal()",
  "error OnlyClient()",
  "error OnlyInvitedFreelancer()",
  "error OnlyMediator()",
  "error BadDecision()",
  "error NotPossibleNow()",
]);

/** The encrypted dollar (cUSDCMock), and the normal one it is made from (USDCMock). */
export const tokenAbi = parseAbi([
  "function underlying() view returns (address)",
  "function confidentialBalanceOf(address owner) view returns (bytes32)",
  "function wrap(address to, uint256 amount)",
  "function confidentialTransferAndCall(address to, bytes32 amount, bytes proof, bytes data)",
]);
export const dollarAbi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount)",
]);

export const MAX_TITLE_LENGTH = 80;
export const MAX_WORK_DAYS = 365;
/** A website limit that catches typing mistakes. The contract allows more. */
export const MAX_PRICE = 1_000_000;
/** How many free test dollars one click gives. */
export const FREE_DOLLARS = 5_000;

/** In the same order as in the contract. */
export const Status = {
  Open: 0,
  Answered: 1,
  Delivered: 2,
  Disputed: 3,
  Paid: 4,
  Returned: 5,
  Cancelled: 6,
  Contested: 7,
  Split: 8,
} as const;
