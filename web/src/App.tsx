import { ThemeSwitch } from "./theme";
import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import { isAddress, zeroHash, type Address, type Hex } from "viem";
import {
  answerDeal,
  decrypt,
  getTestDollars,
  openDeal,
  readBalance,
  readClock,
  readDeal,
  readDealsOf,
  takeStep,
  type Deal,
  type Step,
} from "./actions";
import {
  connectWallet,
  explorerUrl,
  getWallets,
  isPractice,
  makeSession,
  onAccountChange,
  onWalletsChange,
  practicePeople,
  walletName,
  type BrowserWallet,
  type Session,
} from "./connection";
import { contractAddress, FREE_DOLLARS, MAX_PRICE, MAX_TITLE_LENGTH, MAX_WORK_DAYS, Status } from "./contract";
import { explain } from "./messages";

const isSame = (a?: string, b?: string) => a?.toLowerCase() === b?.toLowerCase();
const dollars = (amount: number) => `$${amount.toLocaleString("en-US")}`;
const nameOf = (address: Address) =>
  (isPractice && practicePeople.find((p) => isSame(p.address, address))?.name) ||
  `${address.slice(0, 6)}…${address.slice(-4)}`;

const dateOf = (seconds: number | bigint) =>
  new Date(Number(seconds) * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** The deal in the address bar: "#/deal/3" is deal 3. Anything else is the home page. */
function useDealId(): bigint | null {
  const read = () => location.hash.match(/^#\/deal\/(\d+)$/)?.[1] ?? null;
  const [id, setId] = useState(read);
  useEffect(() => {
    const onChange = () => {
      setId(read());
      scrollTo(0, 0);
    };
    addEventListener("hashchange", onChange);
    return () => removeEventListener("hashchange", onChange);
  }, []);
  return id === null ? null : BigInt(id);
}

/** Runs one action at a time, and keeps what to tell the user about it. */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function run(action: (progress: (text: string) => void) => Promise<void>) {
    setProblem(null);
    setBusy("One moment…");
    try {
      await action(setBusy);
    } catch (error) {
      setProblem(explain(error));
    } finally {
      setBusy(null);
    }
  }
  const messages = (
    <>
      <p className="status" role="status">
        {busy}
      </p>
      {problem && (
        <p className="notice bad" role="alert">
          {problem}
        </p>
      )}
    </>
  );
  return { run, busy: busy !== null, messages };
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const id = useDealId();

  useEffect(() => {
    if (isPractice || !session) return;
    return onAccountChange((next) => {
      // Approving the same account again also triggers this. Then nothing changed.
      if (next?.toLowerCase() === session.account.toLowerCase()) return;
      setSession(next ? makeSession(next) : null);
    });
  }, [session]);

  if (!contractAddress) {
    return (
      <main>
        <section>
          <h1>HushPrice</h1>
          <p className="lead">
            This website isn't connected to a contract yet. Deploy the contract, then put its address in{" "}
            <code>web/.env.local</code>.
          </p>
        </section>
      </main>
    );
  }

  return (
    <>
      <p className="practice">
        {isPractice ? (
          <>
            <strong>Practice mode.</strong> Pretend blockchain, pretend people, no real encryption.
          </>
        ) : (
          <>
            <strong>Demo on BNB testnet.</strong> Test money only. Use a wallet without real funds.
          </>
        )}
      </p>
      <main>
        <div className="top">
          <a className="brand" href="#/">
            <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
              <rect width="32" height="32" rx="7" fill="#173f35" />
              <path d="M7 11h18v11H7z M7 11l9 7 9-7" fill="none" stroke="#f3c969" strokeWidth="2.2" strokeLinejoin="round" />
            </svg>
            HushPrice
          </a>
          <ThemeSwitch />
        </div>
        <Account session={session} onChange={setSession} />
        {/* The key starts each page afresh, so one person never sees another's decrypted number. */}
        {id === null ? (
          <Home key={session?.account} session={session} />
        ) : (
          <DealPage key={`${id}-${session?.account}`} id={id} session={session} />
        )}
        <WhoSeesWhat />
        <footer>
          <p>
            Prices are encrypted with the Zama Protocol. This is a hackathon prototype on a test network and
            has not been audited. It uses test dollars, which have no value.
          </p>
          {explorerUrl && (
            <p>
              <a href={`${explorerUrl}/address/${contractAddress}`} target="_blank" rel="noreferrer">
                View the contract on BscScan
              </a>
            </p>
          )}
        </footer>
      </main>
    </>
  );
}

function Account({ session, onChange }: { session: Session | null; onChange: (s: Session | null) => void }) {
  const { run, busy, messages } = useAction();
  const wallets = useSyncExternalStore(onWalletsChange, getWallets);
  const connect = (wallet?: BrowserWallet) =>
    run(async (progress) => {
      progress("Waiting for your wallet…");
      onChange(makeSession(await connectWallet(wallet)));
    });
  if (isPractice) {
    return (
      <label>
        You are{" "}
        <select
          id="person"
          value={session?.account ?? ""}
          onChange={(e) => onChange(e.target.value ? makeSession(e.target.value as Address) : null)}
        >
          <option value="">choose…</option>
          {practicePeople.map((p) => (
            <option key={p.address} value={p.address}>
              {p.name} ({p.role})
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div>
      {session ? (
        <p className="address">
          Connected as {nameOf(session.account)}
          {walletName() && ` with ${walletName()}`}.{" "}
          <button className="link" onClick={() => onChange(null)}>
            Change wallet
          </button>
        </p>
      ) : wallets.length > 1 ? (
        <>
          <p>Choose a wallet to connect:</p>
          <div className="actions">
            {wallets.map((wallet) => (
              <button key={wallet.id} disabled={busy} onClick={() => connect(wallet)}>
                {wallet.name}
              </button>
            ))}
          </div>
        </>
      ) : (
        <button disabled={busy} onClick={() => connect(wallets[0])}>
          Connect wallet
        </button>
      )}
      {messages}
    </div>
  );
}

// --- Home: open a deal, and see your deals ---

function Home({ session }: { session: Session | null }) {
  return (
    <>
      <header>
        <h1>Do your prices fit? Find out without going first.</h1>
        <p className="lead">
          The client locks the most they'd pay. The freelancer seals the least they'd accept. If the numbers
          fit, that price stays locked for the job and the rest goes back. If they don't, neither number is
          shown and all the money goes back.
        </p>
      </header>
      {session && <MyDeals session={session} />}
      {session && <Wallet session={session} />}
      <section className="card" aria-labelledby="new">
        <div className="card-head">
          <h2 id="new">Open a deal as the client</h2>
        </div>
        {session ? (
          <OpenForm session={session} />
        ) : (
          <p>{isPractice ? "Choose who you are to begin." : "Connect your wallet to begin."}</p>
        )}
      </section>
    </>
  );
}

function MyDeals({ session }: { session: Session }) {
  const [deals, setDeals] = useState<Awaited<ReturnType<typeof readDealsOf>>>([]);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    readDealsOf(session.account)
      .then((found) => current && setDeals(found))
      .catch((e) => current && setProblem(explain(e)));
    return () => {
      current = false;
    };
  }, [session]);

  if (problem) return <p className="notice bad" role="alert">{problem}</p>;
  if (deals.length === 0) return null;
  return (
    <section aria-labelledby="mine">
      <h2 id="mine">Your deals</h2>
      <ul className="deals">
        {deals.map(({ id, deal }) => (
          <li key={String(id)}>
            <a href={`#/deal/${id}`}>
              <strong>{deal.title}</strong>
              <span>{describe(deal, session.account)}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function describe(deal: Deal, me: Address): string {
  const isFreelancer = isSame(me, deal.freelancer);
  switch (deal.status) {
    case Status.Open:
      return isFreelancer ? "Waiting for your price" : `Waiting for ${nameOf(deal.freelancer)}`;
    case Status.Answered:
      return "Result ready";
    case Status.Delivered:
      return isFreelancer ? "Delivered" : "Check the work";
    case Status.Disputed:
      return "Problem reported";
    case Status.Contested:
      return "Not agreed yet";
    case Status.Paid:
      return "Paid";
    case Status.Returned:
      return "Money returned";
    default:
      return "Cancelled";
  }
}

function Wallet({ session }: { session: Session }) {
  const { run, busy, messages } = useAction();
  const [balance, setBalance] = useState<number | null>(null);
  return (
    <section aria-labelledby="wallet">
      <h2 id="wallet">Your test dollars</h2>
      <p className="spaced">
        {balance === null ? (
          "Your balance is encrypted. Only you can see it."
        ) : (
          <>
            You have <strong>{dollars(balance)}</strong>. Only you can see this.
          </>
        )}
      </p>
      <div className="actions">
        <button
          className="secondary"
          disabled={busy}
          onClick={() => run(async () => setBalance(await readBalance(session)))}
        >
          Show my balance
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            run(async (progress) => {
              await getTestDollars(session, progress);
              progress("Reading your new balance…");
              setBalance(await readBalance(session));
            })
          }
        >
          Add {FREE_DOLLARS.toLocaleString("en-US")} test dollars
        </button>
      </div>
      {messages}
    </section>
  );
}

function OpenForm({ session }: { session: Session }) {
  const { run, busy, messages } = useAction();
  const [title, setTitle] = useState("");
  const [freelancer, setFreelancer] = useState("");
  const [workDays, setWorkDays] = useState("14");
  const [budget, setBudget] = useState("");
  const [problems, setProblems] = useState<{ title?: string; freelancer?: string; workDays?: string; budget?: string }>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = title.trim();
    const who = freelancer.trim();
    const found = {
      title: !name
        ? "Say what the job is."
        : new TextEncoder().encode(name).length > MAX_TITLE_LENGTH
          ? "Use a shorter title."
          : undefined,
      freelancer: !isAddress(who)
        ? isPractice
          ? "Choose a freelancer."
          : "Enter a full wallet address. It starts with 0x."
        : isSame(who, session.account)
          ? "Enter the freelancer's address, not your own."
          : undefined,
      workDays:
        Number.isInteger(Number(workDays)) && Number(workDays) >= 1 && Number(workDays) <= MAX_WORK_DAYS
          ? undefined
          : `Enter a whole number from 1 to ${MAX_WORK_DAYS}.`,
      budget: checkAmount(budget),
    };
    setProblems(found);
    if (Object.values(found).some(Boolean)) return;
    run(async (progress) => {
      const deal = { freelancer: who as Address, title: name, workDays: Number(workDays), budget: Number(budget) };
      const id = await openDeal(session, deal, progress);
      location.hash = `#/deal/${id}`;
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field id="title" label="What's the job?" help="Everyone can see this title." problem={problems.title}>
        <input
          id="title"
          className="text"
          autoComplete="off"
          placeholder="Logo for a coffee shop"
          value={title}
          disabled={busy}
          aria-invalid={!!problems.title}
          aria-describedby="title-help"
          onChange={(e) => setTitle(e.target.value)}
        />
      </Field>
      <Field
        id="freelancer"
        label={isPractice ? "Freelancer" : "Freelancer's wallet address"}
        help="Only this wallet can answer, and only once."
        problem={problems.freelancer}
      >
        {isPractice ? (
          <select
            id="freelancer"
            value={freelancer}
            disabled={busy}
            aria-describedby="freelancer-help"
            onChange={(e) => setFreelancer(e.target.value)}
          >
            <option value="">choose…</option>
            {practicePeople
              .filter((p) => !isSame(p.address, session.account))
              .map((p) => (
                <option key={p.address} value={p.address}>
                  {p.name} ({p.role})
                </option>
              ))}
          </select>
        ) : (
          <input
            id="freelancer"
            className="text"
            autoComplete="off"
            spellCheck={false}
            placeholder="0x…"
            value={freelancer}
            disabled={busy}
            aria-invalid={!!problems.freelancer}
            aria-describedby="freelancer-help"
            onChange={(e) => setFreelancer(e.target.value)}
          />
        )}
      </Field>
      <Field
        id="days"
        label="Days to deliver"
        help="Counted from the freelancer's answer. If they're late, you can take your money back."
        problem={problems.workDays}
      >
        <input
          id="days"
          className="text"
          inputMode="numeric"
          autoComplete="off"
          value={workDays}
          disabled={busy}
          aria-invalid={!!problems.workDays}
          aria-describedby="days-help"
          onChange={(e) => setWorkDays(e.target.value)}
        />
      </Field>
      <Field
        id="amount"
        label="The most you'd pay for the whole job"
        help="Encrypted on this device, then locked. The freelancer never sees it. What isn't needed comes back."
        problem={problems.budget}
      >
        <Money value={budget} onChange={setBudget} disabled={busy} invalid={!!problems.budget} />
      </Field>
      <button disabled={busy}>Lock budget and open deal</button>
      {messages}
    </form>
  );
}

// --- One deal ---

function DealPage({ id, session }: { id: bigint; session: Session | null }) {
  const [deal, setDeal] = useState<Deal | null>(null);
  const [clock, setClock] = useState(0);
  const [price, setPrice] = useState<number | null>(null); // decrypted only when asked
  const [problem, setProblem] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [newDeal, now] = await Promise.all([readDeal(id), readClock()]);
    setDeal(newDeal);
    setClock(now);
    setProblem(null);
  }, [id]);

  useEffect(() => {
    refresh().catch((e) => setProblem(explain(e)));
    const timer = setInterval(() => refresh().catch(() => {}), 8_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const home = <a href="#/">← All deals</a>;
  if (!deal) {
    return (
      <section>
        <p>{home}</p>
        {problem ? <p className="notice bad" role="alert">{problem}</p> : <p>Loading the deal…</p>}
      </section>
    );
  }

  const isClient = isSame(session?.account, deal.client);
  const isFreelancer = isSame(session?.account, deal.freelancer);
  const isOpen = deal.status === Status.Open;

  return (
    <>
      <header>
        <p>{home}</p>
        <h1>{deal.title}</h1>
        <p className="lead">
          {nameOf(deal.client)} is the client. {nameOf(deal.freelancer)} is the freelancer, with{" "}
          {deal.workDays} {deal.workDays === 1 ? "day" : "days"} to deliver.
        </p>
      </header>

      <Result
        deal={deal}
        price={price}
        isClient={isClient}
        onSee={
          session && (isClient || isFreelancer)
            ? async () => setPrice(await decrypt(session, deal.price))
            : undefined
        }
      />

      {!session && <p>{isPractice ? "Choose who you are" : "Connect your wallet"} to take part in this deal.</p>}

      {session && isFreelancer && isOpen && (
        <section className="card" aria-labelledby="answer">
          <div className="card-head">
            <h2 id="answer">Your price</h2>
          </div>
          <AnswerForm session={session} id={id} onDone={refresh} />
        </section>
      )}

      {session && (isClient || isFreelancer) && !!price && (
        <NextStep session={session} id={id} deal={deal} price={price} clock={clock} onDone={refresh} />
      )}

      {session && (isClient || (isFreelancer && deal.ask !== zeroHash)) && (
        <section className="card" aria-labelledby="own">
          <div className="card-head">
            <h2 id="own">{isClient ? "Your budget" : "Your lowest price"}</h2>
          </div>
          <OwnNumber session={session} encrypted={isClient ? deal.budget : deal.ask} />
          {isClient && isOpen && <OpenActions session={session} id={id} onDone={refresh} />}
        </section>
      )}
    </>
  );
}

function Result(props: { deal: Deal; price: number | null; isClient: boolean; onSee?: () => Promise<void> }) {
  const { deal, price, isClient, onSee } = props;
  const { run, busy, messages } = useAction();

  if (deal.status === Status.Cancelled) {
    return (
      <section className="result">
        <p>The client cancelled this deal and got the locked money back. Nothing was revealed.</p>
      </section>
    );
  }

  if (price !== null) {
    return (
      <section className="result" aria-live="polite">
        <p className="figure">{price > 0 ? `Match: ${dollars(price)}` : "No match"}</p>
        <p>
          {price === 0
            ? "The freelancer's price is higher than the client's budget. Neither number was shown to the other person, and the client got all the money back."
            : isClient
              ? "The freelancer would do the job for this price. Anything left over from your budget came back to you, and they can't see how much that was."
              : "Your price fits the client's budget. You can't see their budget."}
        </p>
      </section>
    );
  }

  const answered = deal.status !== Status.Open;
  return (
    <section className="result" aria-live="polite">
      <div className="seats" aria-hidden="true">
        <div>
          <span className="seat sealed" />
          Client
        </div>
        <div>
          <span className={answered ? "seat sealed" : "seat"} />
          Freelancer
        </div>
      </div>
      <p>
        {!answered
          ? "The client's budget is locked and sealed. The freelancer hasn't answered yet."
          : onSee
            ? "Both numbers are sealed and compared. Your wallet may ask for a free signature to show you the result."
            : "Both numbers are sealed and compared. Only these two people can see the numbers."}
      </p>
      {answered && onSee && (
        <button disabled={busy} onClick={() => run(onSee)}>
          {busy ? "Decrypting…" : "See the result"}
        </button>
      )}
      {messages}
    </section>
  );
}

/** What each person can do with the locked money. The contract has the same rules. */
function NextStep(props: {
  session: Session;
  id: bigint;
  deal: Deal;
  price: number;
  clock: number;
  onDone: () => Promise<void>;
}) {
  const { session, id, deal, clock, onDone } = props;
  const { run, busy, messages } = useAction();
  const [confirming, setConfirming] = useState(false);
  const isClient = isSame(session.account, deal.client);
  const other = nameOf(isClient ? deal.freelancer : deal.client);
  const amount = dollars(props.price);
  const by = dateOf(deal.deadline);
  const timeIsUp = clock > Number(deal.deadline);

  let text: string;
  let steps: [label: string, step: Step][] = [];
  const pay: [string, Step] = [`Pay ${other} ${amount}`, "pay"];
  const giveBack: [string, Step] = [`Give the ${amount} back`, "giveBack"];

  if (deal.status === Status.Answered && isClient) {
    text = timeIsUp
      ? `${other} hasn't delivered in time. You can take your money back, or still pay.`
      : `${amount} is locked for ${other}, who has until ${by} to deliver. Pay when you're happy with the work. Once they mark it as delivered, you'll have 7 days to report a problem.`;
    steps = timeIsUp ? [[`Take my ${amount} back`, "giveBack"], pay] : [pay];
  } else if (deal.status === Status.Answered) {
    text = timeIsUp
      ? `The time to deliver has passed, so ${other} can take the money back. You can still mark the work as delivered until they do.`
      : `${amount} is locked for you. Deliver the work by ${by}, then mark it as delivered.`;
    steps = [["Mark as delivered", "markDelivered"], giveBack];
  } else if (deal.status === Status.Delivered && isClient) {
    text = timeIsUp
      ? `The time to check the work has passed, so ${other} can collect the ${amount}.`
      : `${other} says the work is done. Check it by ${by}. If you do nothing, ${other} can collect the money.`;
    steps = timeIsUp ? [pay] : [pay, ["Report a problem", "dispute"]];
  } else if (deal.status === Status.Delivered) {
    text = timeIsUp
      ? `${other} didn't react in time, so you can collect your money.`
      : `${other} has until ${by} to check the work. If they do nothing, you can collect the ${amount}.`;
    steps = timeIsUp ? [[`Collect ${amount}`, "pay"], giveBack] : [giveBack];
  } else if (deal.status === Status.Disputed) {
    if (isClient) {
      text = timeIsUp
        ? `${other} didn't react to the problem in time. You can take your money back, or still pay.`
        : `You reported a problem. ${other} has until ${by} to give the ${amount} back or disagree. If they do nothing, you can take it back.`;
      steps = timeIsUp ? [[`Take my ${amount} back`, "giveBack"], pay] : [pay];
    } else {
      text = timeIsUp
        ? `You didn't react to the problem in time, so ${other} can take the ${amount} back.`
        : `${other} reported a problem. Give the ${amount} back or disagree by ${by}. If you do nothing, they can take it back.`;
      steps = timeIsUp ? [giveBack] : [["I disagree", "contest"], giveBack];
    }
  } else if (deal.status === Status.Contested) {
    text = isClient
      ? `${other} disagrees with the problem you reported. The ${amount} stays locked until you pay or they give it back. Talk to each other to settle it.`
      : `You disagreed with the problem. The ${amount} stays locked until ${other} pays or you give it back. Talk to each other to settle it.`;
    steps = [isClient ? pay : giveBack];
  } else if (deal.status === Status.Paid) {
    text = isClient ? `You paid ${other} ${amount}.` : `You received ${amount}.`;
  } else {
    text = isClient ? `Your ${amount} came back to you.` : `The ${amount} went back to ${other}.`;
  }

  const take = (step: Step) =>
    run(async (progress) => {
      await takeStep(session, id, step, progress);
      await onDone();
    });
  // Paying can't be undone, so check first if the work isn't marked as delivered.
  const isEarly = isClient && deal.status === Status.Answered;

  return (
    <section className="card" aria-labelledby="payment">
      <div className="card-head">
        <h2 id="payment">Payment</h2>
      </div>
      <p>{text}</p>
      {confirming && isEarly ? (
        <div className="warning" role="group" aria-labelledby="early">
          <p id="early">
            <strong>{other} hasn't marked the work as delivered.</strong> If you pay now, you can't undo it or report a
            problem later.
          </p>
          <div className="actions">
            <button autoFocus className="secondary" disabled={busy} onClick={() => setConfirming(false)}>
              Don't pay yet
            </button>
            <button disabled={busy} onClick={() => take("pay")}>
              Pay {amount} anyway
            </button>
          </div>
        </div>
      ) : steps.length > 0 && (
        <div className="actions">
          {steps.map(([label, step], index) => (
            <button
              key={step}
              className={index === 0 && step !== "giveBack" ? undefined : "secondary"}
              disabled={busy}
              onClick={() => (step === "pay" && isEarly ? setConfirming(true) : take(step))}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {messages}
    </section>
  );
}

function AnswerForm({ session, id, onDone }: { session: Session; id: bigint; onDone: () => Promise<void> }) {
  const { run, busy, messages } = useAction();
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<string>();

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = checkAmount(amount);
    setProblem(found);
    if (found) return;
    run(async (progress) => {
      await answerDeal(session, id, Number(amount), progress);
      await onDone();
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      <Field
        id="amount"
        label="The least you'd accept for the whole job"
        help="You get one try. The client sees this number only if it fits their budget."
        problem={problem}
      >
        <Money value={amount} onChange={setAmount} disabled={busy} invalid={!!problem} />
      </Field>
      <button disabled={busy}>Seal price and compare</button>
      {messages}
    </form>
  );
}

function OpenActions({ session, id, onDone }: { session: Session; id: bigint; onDone: () => Promise<void> }) {
  const { run, busy, messages } = useAction();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <div className="actions">
        <button
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(location.href);
              setCopied(true);
            })
          }
        >
          {copied ? "Link copied" : "Copy link for the freelancer"}
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            run(async (progress) => {
              await takeStep(session, id, "cancel", progress);
              await onDone();
            })
          }
        >
          Cancel and unlock money
        </button>
      </div>
      {messages}
    </>
  );
}

/** Your own number, decrypted only when you ask for it. */
function OwnNumber({ session, encrypted }: { session: Session; encrypted: Hex }) {
  const { run, busy, messages } = useAction();
  const [amount, setAmount] = useState<number | null>(null);
  return (
    <div>
      <div className="own">
        <p>
          {amount === null ? (
            "Sealed. Only you can open it."
          ) : (
            <>
              You entered <strong>{dollars(amount)}</strong>.
            </>
          )}
        </p>
        <button
          className="link"
          disabled={busy}
          onClick={() =>
            amount === null ? run(async () => setAmount(await decrypt(session, encrypted))) : setAmount(null)
          }
        >
          {amount === null ? "Show it to me" : "Hide"}
        </button>
      </div>
      {messages}
    </div>
  );
}

// --- Small parts ---

// The contract can't see your number, so it can't tell you about a typing
// mistake. That is why the website checks first.
function checkAmount(text: string): string | undefined {
  const amount = Number(text);
  if (!text.trim() || !Number.isInteger(amount)) return "Enter a whole number, such as 800.";
  if (amount < 1 || amount > MAX_PRICE) return `Enter an amount from $1 to ${dollars(MAX_PRICE)}.`;
}

function Field(props: { id: string; label: string; help: string; problem?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={props.id}>{props.label}</label>
      {props.children}
      <p id={`${props.id}-help`} className={props.problem ? "help bad" : "help"}>
        {props.problem ?? props.help}
      </p>
    </div>
  );
}

function Money(props: { value: string; onChange: (text: string) => void; disabled: boolean; invalid: boolean }) {
  return (
    <span className="money">
      <span aria-hidden="true">$</span>
      <input
        id="amount"
        inputMode="numeric"
        autoComplete="off"
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.invalid}
        aria-describedby="amount-help"
        onChange={(e) => props.onChange(e.target.value)}
      />
    </span>
  );
}

function WhoSeesWhat() {
  const rows = [
    ["The client's budget", "Only the client"],
    ["The freelancer's price", "The freelancer, and the client if it fits"],
    ["Whether you matched", "Only the two of you, until someone acts on it"],
    ["The job title, both wallets and each step", "Everyone"],
  ];
  return (
    <section aria-labelledby="who">
      <h2 id="who">Who can see what</h2>
      <dl>
        {rows.map(([what, who]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{who}</dd>
          </div>
        ))}
      </dl>
      <p className="fine">
        Steps after the comparison, such as paying, hint to outsiders that there was a match. They still can't
        see how much. Nobody can settle an argument about the work for you: if a problem is reported and the freelancer disagrees, the money stays locked until one of you gives in.
      </p>
    </section>
  );
}
