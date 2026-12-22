import { useCallback, useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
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
  type Decision,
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
  walletAppLink,
  walletName,
  type BrowserWallet,
  type Session,
} from "./connection";
import { codeUrl, contractAddress, exampleDeal, faucetUrl, FREE_DOLLARS, MAX_TITLE_LENGTH, MAX_WORK_DAYS, Status } from "./contract";
import { Demo } from "./Demo";
import { explain } from "./messages";
import { checkAmount, dollars, Field, Money } from "./parts";
import { ThemeSwitch } from "./theme";

const isSame = (a?: string, b?: string) => a?.toLowerCase() === b?.toLowerCase();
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
            <img src="/logo.svg" width="32" height="32" alt="" />
            HushPrice
          </a>
          <Account session={session} onChange={setSession} />
          <ThemeSwitch />
        </div>
        {/* The key starts each page afresh, so one person never sees another's decrypted number. */}
        {id === null ? (
          <Home key={session?.account} session={session} />
        ) : (
          <DealPage key={`${id}-${session?.account}`} id={id} session={session} />
        )}
        <footer>
          <p>
            Prices are encrypted with the Zama Protocol. This is a hackathon prototype on a test network and
            has not been audited. It uses test dollars, which have no value.
          </p>
          <p className="links">
            <a href={codeUrl} target="_blank" rel="noreferrer">
              Read the code on GitHub
            </a>
            {explorerUrl && (
              <a href={`${explorerUrl}/address/${contractAddress}`} target="_blank" rel="noreferrer">
                View the contract on BscScan
              </a>
            )}
          </p>
        </footer>
      </main>
    </>
  );
}

function Account({ session, onChange }: { session: Session | null; onChange: (s: Session | null) => void }) {
  const { run, busy, messages } = useAction();
  const wallets = useSyncExternalStore(onWalletsChange, getWallets);
  const [appLink, setAppLink] = useState<string | null>(null);
  const connect = (wallet?: BrowserWallet) => {
    const link = wallet ? null : walletAppLink();
    setAppLink(link);
    if (link) return;
    run(async (progress) => {
      progress("Waiting for your wallet…");
      onChange(makeSession(await connectWallet(wallet)));
    });
  };
  if (isPractice) {
    return (
      <label className="account">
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
    <>
      <div className="account">
      {session ? (
        <p className="address">
          {nameOf(session.account)}
          {walletName() && ` in ${walletName()}`}{" "}
          <button className="link" onClick={() => onChange(null)}>
            Change wallet
          </button>
        </p>
      ) : wallets.length > 1 ? (
        <>
          <span>Connect with</span>
            {wallets.map((wallet) => (
              <button key={wallet.id} disabled={busy} onClick={() => connect(wallet)}>
                {wallet.name}
              </button>
            ))}
        </>
      ) : (
        <button disabled={busy} onClick={() => connect(wallets[0])}>
          Connect wallet
        </button>
      )}
      </div>
      <div className="account-messages">
        {messages}
        {appLink && !session && (
          <p className="notice" role="alert">
            Phone browsers can't connect a wallet. <a href={appLink}>Open this page in the MetaMask app</a>
          </p>
        )}
      </div>
    </>
  );
}

// --- Home: open a deal, and see your deals ---

function Home({ session }: { session: Session | null }) {
  if (session) {
    return (
      <>
        <h1>Open a deal, or carry on with one</h1>
        <div className="columns">
          <div className="stack">
            <MyDeals session={session} />
            <Wallet session={session} />
          </div>
          <section className="card" aria-labelledby="new">
            <div className="card-head">
              <h2 id="new">Open a deal as the client</h2>
            </div>
            <OpenForm session={session} />
          </section>
        </div>
        <WhoSeesWhat />
      </>
    );
  }
  return (
    <>
      <div className="hero">
        <header>
          <h1>Do your prices fit? Find out without going first.</h1>
          <p className="lead">
            The client locks a budget. The freelancer seals a price. HushPrice compares them in secret, and you both
            see the price only if it fits.
          </p>
          {exampleDeal !== null && (
            <p className="spaced">
              <a href={`#/deal/${exampleDeal}`}>See a finished deal on BNB testnet</a>
            </p>
          )}
          <p className="help">
            {isPractice ? (
              "To open a deal, choose who you are at the top."
            ) : (
              <>
                To open a real deal, connect MetaMask with a little <FaucetLink /> for fees. The test dollars are free
                too.
              </>
            )}
          </p>
        </header>
        <Demo />
      </div>
      <WhyItMatters />
      {exampleDeal !== null && <Proof id={BigInt(exampleDeal)} />}
      <WhoSeesWhat />
    </>
  );
}

const FaucetLink = () => (
  <a href={faucetUrl} target="_blank" rel="noreferrer">
    free test BNB
  </a>
);

function WhyItMatters() {
  return (
    <section className="split" aria-labelledby="why">
      <div>
        <h2 id="why">Whoever names a price first loses out</h2>
        <p className="lead">
          Sari needs a website and can pay up to $1,000. Budi would build it for $800. They'd both be happy, but
          neither wants to speak first.
        </p>
      </div>
      <dl>
        <div>
          <dt>If Sari says $1,000 first</dt>
          <dd>Budi has no reason to ask for less.</dd>
        </div>
        <div>
          <dt>If Budi says $800 first</dt>
          <dd>Sari may bargain him down from there.</dd>
        </div>
        <div className="best">
          <dt>With HushPrice</dt>
          <dd>They agree on $800, already locked for Budi. He never learns that Sari could pay more.</dd>
        </div>
      </dl>
    </section>
  );
}

/** A finished deal, read live, exactly as any stranger sees it. */
function Proof({ id }: { id: bigint }) {
  const [deal, setDeal] = useState<Deal | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    readDeal(id).then(setDeal, () => setFailed(true));
  }, [id]);
  const show = (reference?: Hex) => (reference ? stored(reference) : failed ? "Couldn't load" : "Loading…");
  return (
    <section className="split" aria-labelledby="proof">
      <div>
        <h2 id="proof">This deal is public. Try to find the price.</h2>
        <p className="lead">
          We made this test deal on BNB testnet. These codes are all that the public blockchain shows of its numbers.
        </p>
        <p className="fine">
          Each code points to an encrypted number and doesn't reveal it.{" "}
          <a href={`${explorerUrl}/address/${contractAddress}`} target="_blank" rel="noreferrer">
            Check the contract on BscScan
          </a>
        </p>
      </div>
      <dl>
        <div>
          <dt>Job</dt>
          <dd>{deal ? <a href={`#/deal/${id}`}>{deal.title}</a> : show()}</dd>
        </div>
        <div>
          <dt>The client's budget</dt>
          <dd>{show(deal?.budget)}</dd>
        </div>
        <div>
          <dt>The freelancer's price</dt>
          <dd>{show(deal?.ask)}</dd>
        </div>
        <div>
          <dt>The result</dt>
          <dd>{show(deal?.price)}</dd>
        </div>
      </dl>
    </section>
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
    <section className="card" aria-labelledby="mine">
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
  if (isSame(me, deal.mediator)) return deal.status === Status.Contested ? "Waiting for your decision" : "You're the mediator";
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
      return "With the mediator";
    case Status.Split:
      return "Money split";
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
    <section className="card" aria-labelledby="wallet">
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
      {!isPractice && (
        <p className="help">
          Each step also needs a little <FaucetLink /> for fees.
        </p>
      )}
      {messages}
    </section>
  );
}

function OpenForm({ session }: { session: Session }) {
  const { run, busy, messages } = useAction();
  const [title, setTitle] = useState("");
  const [freelancer, setFreelancer] = useState("");
  const [mediator, setMediator] = useState("");
  const [workDays, setWorkDays] = useState("14");
  const [budget, setBudget] = useState("");
  const [problems, setProblems] = useState<{ title?: string; freelancer?: string; mediator?: string; workDays?: string; budget?: string }>({});

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = title.trim();
    const who = freelancer.trim();
    const decider = mediator.trim();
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
      mediator: !isAddress(decider)
        ? isPractice
          ? "Choose a mediator."
          : "Enter a full wallet address. It starts with 0x."
        : isSame(decider, session.account) || isSame(decider, who)
          ? "Choose someone who is neither you nor the freelancer."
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
      const deal = {
        freelancer: who as Address,
        mediator: decider as Address,
        title: name,
        workDays: Number(workDays),
        budget: Number(budget),
      };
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
      <PersonField
        id="freelancer"
        label="Freelancer"
        help="Only this wallet can answer, and only once."
        problem={problems.freelancer}
        value={freelancer}
        onChange={setFreelancer}
        disabled={busy}
        me={session.account}
      />
      <PersonField
        id="mediator"
        label="Mediator"
        help="Someone you both trust. They decide only if you disagree about the work, and never see the prices."
        problem={problems.mediator}
        value={mediator}
        onChange={setMediator}
        disabled={busy}
        me={session.account}
      />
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

function PersonField(props: {
  id: string;
  label: string;
  help: string;
  problem?: string;
  value: string;
  onChange: (address: string) => void;
  disabled: boolean;
  me: Address;
}) {
  const { id, value, disabled, onChange } = props;
  return (
    <Field id={id} label={isPractice ? props.label : `${props.label}'s wallet address`} help={props.help} problem={props.problem}>
      {isPractice ? (
        <select id={id} value={value} disabled={disabled} aria-describedby={`${id}-help`} onChange={(e) => onChange(e.target.value)}>
          <option value="">choose…</option>
          {practicePeople
            .filter((p) => !isSame(p.address, props.me))
            .map((p) => (
              <option key={p.address} value={p.address}>
                {p.name} ({p.role})
              </option>
            ))}
        </select>
      ) : (
        <input
          id={id}
          className="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="0x…"
          value={value}
          disabled={disabled}
          aria-invalid={!!props.problem}
          aria-describedby={`${id}-help`}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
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

  const home = <a href="#/">← Home</a>;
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
  const isMediator = isSame(session?.account, deal.mediator);
  const isOpen = deal.status === Status.Open;

  return (
    <>
      <header>
        <p>{home}</p>
        <h1>{deal.title}</h1>
      </header>
      <Progress deal={deal} price={price} />

      <div className="columns deal">
        <div className="stack">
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
          {session && isFreelancer && isOpen && (
            <section className="card" aria-labelledby="answer">
              <div className="card-head">
                <h2 id="answer">Your price</h2>
              </div>
              <AnswerForm session={session} id={id} mediator={deal.mediator} onDone={refresh} />
            </section>
          )}
          {session && isClient && isOpen && <Invite session={session} id={id} onDone={refresh} />}
          {session && (isClient || isFreelancer) && !!price && (
            <NextStep session={session} id={id} deal={deal} price={price} clock={clock} onDone={refresh} />
          )}
          {session && isMediator && (
            <Mediation session={session} id={id} deal={deal} clock={clock} onDone={refresh} />
          )}
        </div>

        <div className="stack">
          <section className="card" aria-labelledby="facts">
            <h2 id="facts">The deal</h2>
            <dl>
              <div>
                <dt>Client</dt>
                <dd>
                  <Person address={deal.client} isYou={isClient} />
                </dd>
              </div>
              <div>
                <dt>Freelancer</dt>
                <dd>
                  <Person address={deal.freelancer} isYou={isFreelancer} />
                </dd>
              </div>
              <div>
                <dt>Mediator</dt>
                <dd>
                  <Person address={deal.mediator} isYou={isMediator} />
                </dd>
              </div>
              <div>
                <dt>Time to deliver</dt>
                <dd>
                  {deal.workDays} {deal.workDays === 1 ? "day" : "days"}
                </dd>
              </div>
            </dl>
            {!session && (
              <p className="fine">
                Is this your deal? {isPractice ? "Choose who you are" : "Connect your wallet"} at the top to take part.
              </p>
            )}
          </section>
          {session && (isClient || (isFreelancer && deal.ask !== zeroHash)) && (
            <section className="card" aria-labelledby="own">
              <div className="card-head">
                <h2 id="own">{isClient ? "Your budget" : "Your lowest price"}</h2>
              </div>
              <OwnNumber session={session} encrypted={isClient ? deal.budget : deal.ask} />
            </section>
          )}
        </div>
      </div>

      <DealPrivacy deal={deal} />
    </>
  );
}

function Person({ address, isYou }: { address: Address; isYou: boolean }) {
  const name = nameOf(address);
  return (
    <>
      {explorerUrl ? (
        <a href={`${explorerUrl}/address/${address}`} target="_blank" rel="noreferrer">
          {name}
        </a>
      ) : (
        name
      )}
      {isYou && " (you)"}
    </>
  );
}

/** Where the deal stands. It never shows outsiders whether the prices fit. */
function Progress({ deal, price }: { deal: Deal; price: number | null }) {
  const { status } = deal;
  const isOver = status === Status.Paid || status === Status.Returned || status === Status.Split;
  const work = {
    [Status.Answered]: price ? "Under way" : "If the prices fit",
    [Status.Delivered]: "Delivered, being checked",
    [Status.Disputed]: "Problem reported",
    [Status.Contested]: "The mediator decides",
  }[status as number];

  let steps: [name: string, note?: string][];
  let done: number;
  if (status === Status.Cancelled) {
    steps = [["Budget locked"], ["Cancelled", "Money returned"]];
    done = 2;
  } else if (price === 0) {
    steps = [["Budget locked"], ["Prices compared", "No match"], ["Money returned"]];
    done = 3;
  } else {
    steps = [
      ["Budget locked"],
      ["Prices compared", status === Status.Open ? "Waiting for the freelancer" : undefined],
      ["Work", work],
      [status === Status.Returned ? "Money returned" : status === Status.Split ? "Money split" : "Paid"],
    ];
    done = status === Status.Open ? 1 : isOver ? 4 : 2;
  }
  return (
    <ol className="progress" aria-label="Progress">
      {steps.map(([name, note], index) => (
        <li
          key={name}
          className={index < done ? "done" : undefined}
          aria-current={index === done ? "step" : undefined}
        >
          <strong>
            {name}
            {index < done && <span className="hidden"> (done)</span>}
          </strong>
          {note && <span>{note}</span>}
        </li>
      ))}
    </ol>
  );
}

/** What each person can see in this deal, with what is really stored on the blockchain. */
/**
 * What the blockchain stores in place of a private number. Only the start is
 * shown: the end is a label for the network and number type, the same in every code.
 */
const stored = (reference: Hex) =>
  reference === zeroHash ? "Nothing yet" : <code title={reference}>{`${reference.slice(0, 14)}…`}</code>;

function DealPrivacy({ deal }: { deal: Deal }) {
  const rows = [
    ["Client's budget", "Can open it", "Hidden", "Hidden", stored(deal.budget)],
    ["Freelancer's price", "Only if it fits", "Can open it", "Hidden", stored(deal.ask)],
    ["Result", "Can open it", "Can open it", "Hidden", stored(deal.price)],
    ["Title, wallets and steps", "Visible", "Visible", "Visible", "Visible"],
  ] as const;
  const people = ["Client", "Freelancer", "Mediator", "Everyone else"];
  return (
    <section aria-labelledby="privacy">
      <h2 id="privacy">Who can see what in this deal</h2>
      <table>
        <thead>
          <tr>
            <td />
            {people.map((who) => (
              <th key={who} scope="col">
                {who}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([what, ...views]) => (
            <tr key={what}>
              <th scope="row">{what}</th>
              {views.map((view, index) => (
                <td key={people[index]} data-who={people[index]}>
                  {view}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">
        {isPractice
          ? "The codes stand in for encrypted numbers. Practice mode doesn't really encrypt them."
          : "The codes are what the public blockchain stores: each points to an encrypted number, and doesn't reveal it."}{" "}
        Steps after the comparison, such as paying, hint that there was a match, but not how much.
        {explorerUrl && (
          <>
            {" "}
            <a href={`${explorerUrl}/address/${contractAddress}`} target="_blank" rel="noreferrer">
              Check the contract on BscScan
            </a>
          </>
        )}
      </p>
    </section>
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
  const outcome =
    deal.status === Status.Paid
      ? "The locked money was paid to the freelancer. "
      : deal.status === Status.Returned
        ? "The locked money went back to the client. "
        : deal.status === Status.Split
        ? "The locked money was split in half. "
        : "Both numbers are sealed and compared. ";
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
            ? `${outcome}Your wallet may ask for a free signature to show you the result.`
            : `${outcome}The amounts stay private.`}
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
        : `You reported a problem. ${other} has until ${by} to give the ${amount} back or disagree. If they disagree, the mediator decides. If they do nothing, you can take it back.`;
      steps = timeIsUp ? [[`Take my ${amount} back`, "giveBack"], pay] : [pay];
    } else {
      text = timeIsUp
        ? `You didn't react to the problem in time, so ${other} can take the ${amount} back.`
        : `${other} reported a problem. Give the ${amount} back or disagree by ${by}. If you disagree, the mediator decides. If you do nothing, they can take it back.`;
      steps = timeIsUp ? [giveBack] : [["I disagree", "contest"], giveBack];
    }
  } else if (deal.status === Status.Contested) {
    text = timeIsUp
      ? `The mediator didn't decide in time. Either of you can now split the ${amount} in half.`
      : `You and ${other} disagree, so ${nameOf(deal.mediator)} decides by ${by} who gets the ${amount}. Tell them your side. You can still settle it yourselves.`;
    const giveIn = isClient ? pay : giveBack;
    steps = timeIsUp ? [["Split it in half", "split"], giveIn] : [giveIn];
  } else if (deal.status === Status.Paid) {
    text = isClient ? `${other} received ${amount}.` : `You received ${amount}.`;
  } else if (deal.status === Status.Split) {
    text = `The ${amount} was split. You each got ${dollars(props.price / 2)}.`;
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

/** The mediator's part. They never see an amount, and don't need one to decide. */
function Mediation(props: { session: Session; id: bigint; deal: Deal; clock: number; onDone: () => Promise<void> }) {
  const { session, id, deal, clock, onDone } = props;
  const { run, busy, messages } = useAction();
  const [chosen, setChosen] = useState<Decision | null>(null);
  const client = nameOf(deal.client);
  const freelancer = nameOf(deal.freelancer);
  const canDecide = deal.status === Status.Contested && clock <= Number(deal.deadline);
  const isOver = ([Status.Paid, Status.Returned, Status.Cancelled, Status.Split] as number[]).includes(deal.status);
  const choices: [label: string, decision: Decision, result: string][] = [
    [`Pay ${freelancer}`, "decidePay", `All the locked money goes to ${freelancer}.`],
    [`Return it to ${client}`, "decideReturn", `All the locked money goes back to ${client}.`],
    ["Split it in half", "decideSplit", "Each side gets half of the locked money."],
  ];
  const choice = choices.find(([, decision]) => decision === chosen);

  return (
    <section className="card" aria-labelledby="mediation">
      <h2 id="mediation">You're the mediator</h2>
      <p className="spaced">
        {canDecide
          ? `${client} reported a problem and ${freelancer} disagrees. Talk to both, look at the work, then decide by ${dateOf(deal.deadline)}. You don't see the amount.`
          : isOver
            ? "This deal is finished. There's nothing for you to do."
            : deal.status === Status.Contested
              ? `The time to decide has passed. ${client} or ${freelancer} can now split the money in half.`
              : `There's nothing for you to do unless ${client} and ${freelancer} disagree about the work.`}
      </p>
      {canDecide &&
        (choice ? (
          <div className="warning" role="group" aria-labelledby="decision">
            <p id="decision">
              <strong>{choice[2]}</strong> This is final and can't be undone.
            </p>
            <div className="actions">
              <button autoFocus className="secondary" disabled={busy} onClick={() => setChosen(null)}>
                Go back
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  run(async (progress) => {
                    await takeStep(session, id, choice[1], progress);
                    await onDone();
                  })
                }
              >
                Confirm: {choice[0]}
              </button>
            </div>
          </div>
        ) : (
          <div className="actions">
            {choices.map(([label, decision]) => (
              <button key={decision} className="secondary" onClick={() => setChosen(decision)}>
                {label}
              </button>
            ))}
          </div>
        ))}
      {messages}
    </section>
  );
}

function AnswerForm(props: { session: Session; id: bigint; mediator: Address; onDone: () => Promise<void> }) {
  const { session, id, mediator, onDone } = props;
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
      <p className="accept">
        <strong>By answering, you accept <Person address={mediator} isYou={false} /> as the mediator.</strong> They
        decide who gets the money if you two disagree about the work. If you don't know or trust them, don't answer.
        Ask the client to choose someone else.
      </p>
      <button disabled={busy}>Seal price and compare</button>
      {messages}
    </form>
  );
}

function Invite({ session, id, onDone }: { session: Session; id: bigint; onDone: () => Promise<void> }) {
  const { run, busy, messages } = useAction();
  const [copied, setCopied] = useState(false);
  return (
    <section className="card" aria-labelledby="invite">
      <h2 id="invite">Invite the freelancer</h2>
      <p className="spaced">Your deal is open. Send them this page's link so they can seal their price.</p>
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
    </section>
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

function WhoSeesWhat() {
  const rows = [
    ["The client's budget", "Only the client"],
    ["The freelancer's price", "The freelancer, and the client if it fits"],
    ["Whether you matched", "Only the two of you, until someone acts on it"],
    ["The job title, the wallets and each step", "Everyone"],
  ];
  return (
    <section className="split" aria-labelledby="who">
      <div>
        <h2 id="who">Who can see what</h2>
        <p className="fine">
          Steps after the comparison, such as paying, hint to outsiders that there was a match. They still can't
          see how much.
        </p>
        <p className="fine">
          If you disagree about the work, a mediator you both accepted decides who gets the money, without seeing
          the amount. If they stay silent for 14 days, either of you can split it in half.
        </p>
      </div>
      <dl>
        {rows.map(([what, who]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{who}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
