import type { ReactNode } from "react";
import { MAX_PRICE } from "./contract";

export const dollars = (amount: number) => 
  `$${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2 })}`;

// The contract can't see your number, so it can't tell you about a typing
// mistake. That is why the website checks first.
export function checkAmount(text: string): string | undefined {
  const amount = Number(text);
  if (!text.trim() || !Number.isInteger(amount)) return "Enter a whole number, such as 800.";
  if (amount < 1 || amount > MAX_PRICE) return `Enter an amount from $1 to ${dollars(MAX_PRICE)}.`;
}

export function Field(props: { id: string; label: string; help: string; problem?: string; children: ReactNode }) {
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

export function Money(props: {
  id?: string;
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  invalid: boolean;
}) {
  const id = props.id ?? "amount";
  return (
    <span className="money">
      <span aria-hidden="true">$</span>
      <input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        value={props.value}
        disabled={props.disabled}
        aria-invalid={props.invalid}
        aria-describedby={`${id}-help`}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </span>
  );
}
