import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

const VARIANTS: Record<Variant, string> = {
  // Inverse button: the one high-contrast control on screen, like native
  // "default" buttons. Amber stays reserved for live state.
  primary: "bg-hi text-canvas hover:bg-hi/90 active:bg-hi/80",
  secondary:
    "bg-raised text-hi border border-line-strong hover:bg-hover active:bg-hover/70",
  ghost: "text-dim hover:text-hi hover:bg-hover active:bg-hover/70",
  danger:
    "text-bad border border-bad/30 hover:bg-bad/10 active:bg-bad/20",
};

export function Button({
  variant = "secondary",
  className = "",
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  children: ReactNode;
}) {
  return (
    <button
      {...rest}
      className={`inline-flex h-8 items-center justify-center gap-1.5 rounded px-3 text-base font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-sm border border-line-strong bg-inset px-1 font-sans text-[10.5px] leading-[15px] text-dim">
      {children}
    </kbd>
  );
}

export type LampState = "live" | "starting" | "off" | "bad";

// Literal class strings on purpose: Tailwind only keeps classes it can find
// as whole words in the source, so `lamp-${state}` would be purged.
const LAMP_CLASS: Record<LampState, string> = {
  live: "lamp lamp-live",
  starting: "lamp lamp-starting",
  off: "lamp lamp-off",
  bad: "lamp lamp-bad",
};

export function Lamp({ state }: { state: LampState }) {
  return <span className={LAMP_CLASS[state]} aria-hidden="true" />;
}

export function tunnelLampState(status: string): LampState {
  if (status === "live") return "live";
  if (status === "starting") return "starting";
  if (status === "down") return "bad";
  return "off";
}

/** The Beacon mark: a lamp with a signal arc on each side. */
export function BeaconMark({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className="text-lamp"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="2.2" fill="currentColor" />
      <path
        d="M4.3 4.3a5.2 5.2 0 0 0 0 7.4M11.7 4.3a5.2 5.2 0 0 1 0 7.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Label/value pairs separated by hairlines -- one bordered strip instead
 *  of a row of identical cards. */
export function StatStrip({
  items,
}: {
  items: { label: string; value: ReactNode; hint?: string }[];
}) {
  return (
    <dl className="grid grid-flow-col auto-cols-fr divide-x divide-line overflow-hidden rounded-lg border border-line bg-raised/50">
      {items.map((it) => (
        <div key={it.label} className="min-w-0 px-4 py-3">
          <dt className="text-xs text-dim">{it.label}</dt>
          <dd className="tabular mt-0.5 truncate text-xl font-semibold tracking-tight text-hi">
            {it.value}
          </dd>
          {it.hint && <div className="tabular truncate text-xs text-faint">{it.hint}</div>}
        </div>
      ))}
    </dl>
  );
}
