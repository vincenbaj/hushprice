# HushPrice

**Find out if your prices fit, without saying yours first.**

A client locks the most they would pay, in encrypted dollars. One invited freelancer
enters the least they would accept. A contract on BNB Smart Chain compares the two
numbers without opening them, using the Zama Protocol.

- **They fit:** the freelancer's price stays locked for the job. The rest goes back to
  the client, and the freelancer never learns how much that was.
- **They don't:** both learn only "no match", and all the money goes back.

Example: with a budget of $1,000 and a price of $800, it's a match at $800. The other
$200 goes back, and the freelancer never learns that the client could have paid more.

**Try it:** [hushprice.vercel.app](https://hushprice.vercel.app). The home page has a
simulation that needs no wallet, and a
[finished deal](https://hushprice.vercel.app/#/deal/1) showing what the public can see.

To open a real deal, you need
[MetaMask](https://metamask.io) and a little test BNB for fees. The website gives you
free test dollars. OKX Wallet couldn't show the network fee on BNB testnet when we
tried it, so please use MetaMask. To play both sides of a deal, use two accounts.

**The contract, live on BNB testnet:**
[`0xe60903939d9dCe4CeE80826bE2F12f4Ab738753a`](https://testnet.bscscan.com/address/0xe60903939d9dCe4CeE80826bE2F12f4Ab738753a)

Its source code is [verified on Sourcify](https://repo.sourcify.dev/97/0xe60903939d9dCe4CeE80826bE2F12f4Ab738753a) (exact match).

It has not been audited. It uses test dollars, which have no value.

In the code and on the network, the contract is called `PriceMatch`, the project's first name.

## What stays encrypted, and who can decrypt it

| Information | Who can decrypt it |
|---|---|
| The client's budget | Only the client |
| The freelancer's lowest price | The freelancer, and the client if it fits |
| The result | Only those two people |
| Each person's balance | Only that person |

Not hidden: the job title, both wallet addresses, the days to deliver, and each step
taken. Paying or delivering hints that there was a match, but not at what price.

## How it works

The heart of `src/PriceMatch.sol` is two lines:

```solidity
euint64 price = FHE.select(FHE.le(ask, deal.budget), ask, FHE.asEuint64(0));
send(deal.client, FHE.sub(deal.budget, price));
```

The first means "if the ask fits the budget, the price is the ask, otherwise 0". The
second gives back what isn't needed. The contract does exactly the same steps for a
match and for no match, so it never reveals which one happened.

**A budget can't be faked.** The budget is the amount that really arrived. A client who
types more than they own locks 0, which never matches.

**The freelancer gets one try.** With unlimited tries, they could find the budget by
lowering their price until it matched.

### Who may move the locked money

| Situation | Client | Freelancer |
|---|---|---|
| No answer yet | Can cancel and get it back | - |
| Working | Can pay | Can give it back |
| Delivery is late | Can take it back, or pay | Can give it back |
| Delivered, first 7 days | Can pay, or report a problem | Can give it back |
| Delivered, client silent for 7 days | Can pay | Can collect it |
| Problem reported, first 7 days | Can pay | Can give it back, or disagree |
| Problem reported, freelancer silent for 7 days | Can take it back, or pay | Can give it back |
| Freelancer disagreed | Can pay | Can give it back |

Going silent never helps: a silent client lets the freelancer collect, and a silent
freelancer lets the client take the money back.

## How it differs from similar projects

- **FairPrice** also matches private ranges, but on its own server, so people have
  to trust the company with their numbers.
- **SealedRate**, in the same hackathon track, is an auction with many bidders that
  publishes the winner and the winning rate, and is paid after it ends. HushPrice is
  a private talk between two people. It publishes no price, and the money is locked
  before the freelancer answers.

## Run the tests

```bash
forge test
```

Optional, about a minute and a half: play one paid deal on a temporary copy of BNB
testnet, with Zama's real test dollar, cUSDCMock.

```bash
FORK_TEST=true forge test --match-contract ForkTest
```

## Try the website in practice mode

No wallet or money needed. The first time on a new computer:

```bash
npm --prefix web install
```

Then:

```bash
npm --prefix web run practice
```

Open http://localhost:5173 and switch between Sari, Budi and Citra. Press Ctrl+C to
stop; each start is a clean slate. Practice mode does not really encrypt anything.

## Deploy to BNB testnet

You need a wallet made only for testing, with about 0.0005 test BNB in it. Each
person who uses the website also needs a little test BNB for network fees. Test dollars
are free, from a button on the website.

**1. Rehearse.** This sends nothing and needs no wallet:

```bash
forge script script/Deploy.s.sol --rpc-url bnb_smart_chain_testnet --legacy
```

**2. Save your test wallet's key, once.** Type the key and a new password yourself.
Never put the key in a file, in a chat or on GitHub:

```bash
cast wallet import hackathon --interactive
```

**3. Deploy for real:**

```bash
forge script script/Deploy.s.sol --rpc-url bnb_smart_chain_testnet --account hackathon --legacy --broadcast
```

**4. Connect the website.** Copy `web/.env.example` to `web/.env.local`, paste the
contract's address into it, then run:

```bash
npm --prefix web run dev
```

## Known limits

- **Nobody settles arguments.** The contract can't judge the work. If the client reports a
  problem and the freelancer disagrees, the money stays locked until the client pays or
  the freelancer gives it back. If neither does, it stays forever.
- A freelancer can mark work as delivered without doing it. The client has 7 days to
  report that.
- Turning normal dollars into encrypted ones is public. Someone watching a wallet could
  guess the most it can afford, but not the budget it chose.
- A freelancer may ask for more than their true minimum.
- Privacy relies on Zama's network of key holders not working together to decrypt.

## Before mainnet

1. Zama's BNB Chain mainnet, which is planned for 2027
2. A security audit
3. A fair way to settle arguments, such as a mediator both people choose
4. Sponsored network fees, so people don't need BNB to take part
