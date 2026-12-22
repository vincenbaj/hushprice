import { useState } from "react";

type Theme = "light" | "dark";

const icon = {
  width: 20,
  height: 20,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
} as const;

const Sun = () => (
  <svg {...icon}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </svg>
);

const Moon = () => (
  <svg {...icon}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
  </svg>
);

/** Lets people choose light or dark. index.html applies the choice before the page appears. */
export function ThemeSwitch() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme as Theme);

  function choose(next: Theme) {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Storage can be blocked. The choice then lasts until the page is reloaded.
    }
  }

  return (
    <div className="theme" role="group" aria-label="Colours">
      <button type="button" aria-label="Light mode" title="Light mode" aria-pressed={theme === "light"} onClick={() => choose("light")}>
        <Sun />
      </button>
      <button type="button" aria-label="Dark mode" title="Dark mode" aria-pressed={theme === "dark"} onClick={() => choose("dark")}>
        <Moon />
      </button>
    </div>
  );
}
