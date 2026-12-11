import { useEffect, useState } from "react";
import { BeaconMark } from "./ui";
import {
  closeApp,
  isFrameless,
  isMaximized,
  makeDraggable,
  minimizeWindow,
  releaseDraggable,
  toggleMaximize,
} from "../lib/neutralino";

const DRAG_ID = "beacon-titlebar-drag";

const glyph = { fill: "none", stroke: "currentColor", strokeWidth: 1 } as const;

function WinButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-full w-[46px] items-center justify-center text-dim transition-colors ${
        danger ? "hover:bg-bad hover:text-white" : "hover:bg-hover hover:text-hi"
      }`}
    >
      {children}
    </button>
  );
}

/** Custom title bar. Only rendered when the window is borderless; with a
 *  native frame (or in a plain browser) the OS draws its own. */
export default function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isFrameless) return;
    void makeDraggable(DRAG_ID);
    const sync = () => void isMaximized().then(setMaximized);
    sync();
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("resize", sync);
      void releaseDraggable(DRAG_ID);
    };
  }, []);

  if (!isFrameless) return null;

  return (
    <header className="flex h-9 flex-none items-stretch border-b border-line bg-side">
      <div
        id={DRAG_ID}
        className="flex flex-1 items-center gap-2 pl-3"
        onDoubleClick={() => void toggleMaximize().then(setMaximized)}
      >
        <BeaconMark />
        <span className="text-sm font-semibold tracking-tight text-hi">
          Beacon
        </span>
      </div>
      <div className="flex">
        <WinButton label="Minimize" onClick={() => void minimizeWindow()}>
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M0 5.5h10" {...glyph} />
          </svg>
        </WinButton>
        <WinButton
          label={maximized ? "Restore" : "Maximize"}
          onClick={() => void toggleMaximize().then(setMaximized)}
        >
          {maximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <path d="M2.5 2.5v-2h7v7h-2M.5 2.5h7v7h-7z" {...glyph} />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x=".5" y=".5" width="9" height="9" {...glyph} />
            </svg>
          )}
        </WinButton>
        <WinButton label="Close" danger onClick={() => void closeApp()}>
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M0 0l10 10M10 0L0 10" {...glyph} />
          </svg>
        </WinButton>
      </div>
    </header>
  );
}
