import { useState, type FormEvent } from "react";
import { checkAmount, dollars, Field, Money } from "./parts";

/** Play both sides without a wallet. Only a simulation: nothing is encrypted or sent. */
export function Demo() {
  const [budget, setBudget] = useState("1000");
  const [ask, setAsk] = useState("800");
  const [problems, setProblems] = useState<{ budget?: string; ask?: string }>({});
  const [compared, setCompared] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const found = { budget: checkAmount(budget), ask: checkAmount(ask) };
    setProblems(found);
    setCompared(!found.budget && !found.ask);
  }

  return (
    <section className="result demo" aria-labelledby="demo">
      <div className="demo-head">
        <h2 id="demo">Try it without a wallet</h2>
        <p>A simulation. Nothing is encrypted or sent.</p>
      </div>
      {compared ? (
        <Views budget={Number(budget)} ask={Number(ask)} onAgain={() => setCompared(false)} />
      ) : (
        <form onSubmit={submit} noValidate>
          <div className="sides">
            <Field id="demo-budget" label="You're the client" help="The most you'd pay" problem={problems.budget}>
              <Money id="demo-budget" value={budget} onChange={setBudget} invalid={!!problems.budget} />
            </Field>
            <Field id="demo-ask" label="You're the freelancer" help="The least you'd accept" problem={problems.ask}>
              <Money id="demo-ask" value={ask} onChange={setAsk} invalid={!!problems.ask} />
            </Field>
          </div>
          <button>Seal and compare</button>
        </form>
      )}
    </section>
  );
}

function Views({ budget, ask, onAgain }: { budget: number; ask: number; onAgain: () => void }) {
  const fits = ask <= budget;
  const left = budget - ask;
  const answer = fits ? `Match: ${dollars(ask)}` : "No match";
  const views = [
    {
      who: "The client sees",
      answer,
      note: !fits
        ? `All ${dollars(budget)} comes back. The freelancer's price stays hidden.`
        : left > 0
          ? `That stays locked for the job. The other ${dollars(left)} comes back.`
          : "That stays locked for the job.",
    },
    { who: "The freelancer sees", answer, note: "The client's budget stays hidden." },
    { who: "Everyone else sees", answer: "Two sealed numbers", note: "No amounts, and not whether they fit." },
  ];
  return (
    <div role="status">
      <ul className="views">
        {views.map((view) => (
          <li key={view.who}>
            <span>{view.who}</span>
            <strong>{view.answer}</strong>
            <span>{view.note}</span>
          </li>
        ))}
      </ul>
      <button autoFocus onClick={onAgain}>
        Try other numbers
      </button>
    </div>
  );
}
