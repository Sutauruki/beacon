import { ChevronRight, History, Plus } from "lucide-react";
import type { Tunnel } from "../api";
import { Kbd, Lamp, tunnelLampState } from "./ui";
import { shortHost } from "../lib/format";

interface Props {
  active: Tunnel[];
  pastCount: number;
  selectedId: string | null;
  newSelected: boolean;
  historySelected: boolean;
  onNew: () => void;
  onSelect: (id: string) => void;
  onHistory: () => void;
}

export default function Sidebar({
  active,
  pastCount,
  selectedId,
  newSelected,
  historySelected,
  onNew,
  onSelect,
  onHistory,
}: Props) {
  return (
    <nav
      aria-label="Tunnels"
      className="flex w-[236px] flex-none flex-col border-r border-line bg-side"
    >
      <div className="p-3">
        <button
          onClick={onNew}
          className={`flex h-8 w-full items-center gap-2 rounded border px-2.5 text-base font-medium transition-colors ${
            newSelected
              ? "border-line-strong bg-hover text-hi"
              : "border-line bg-raised text-hi hover:bg-hover"
          }`}
        >
          <Plus size={15} className="text-dim" />
          <span className="flex-1 text-left">New tunnel</span>
          <Kbd>Ctrl N</Kbd>
        </button>
      </div>

      <div className="px-4 pb-1 pt-2 text-xs font-medium text-faint">
        Active
      </div>
      <ul className="min-h-0 flex-1 space-y-px overflow-y-auto px-2 pb-2">
        {active.length === 0 && (
          <li className="px-2 py-1.5 text-sm text-faint">
            Nothing is shared right now.
          </li>
        )}
        {active.map((t, i) => {
          const selected = t.id === selectedId;
          return (
            <li key={t.id}>
              <button
                onClick={() => onSelect(t.id)}
                aria-current={selected ? "page" : undefined}
                className={`group flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left transition-colors ${
                  selected ? "bg-hover" : "hover:bg-raised"
                }`}
              >
                <Lamp state={tunnelLampState(t.status)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-medium text-hi">
                    localhost:{t.localPort}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-faint">
                    {t.publicUrl ? shortHost(t.publicUrl) : "Connecting…"}
                  </span>
                </span>
                {i < 9 && (
                  <span className="text-[10.5px] text-faint opacity-0 transition-opacity group-hover:opacity-100">
                    Ctrl {i + 1}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-line p-2">
        <button
          onClick={onHistory}
          aria-current={historySelected ? "page" : undefined}
          className={`flex h-8 w-full items-center gap-2.5 rounded px-2 text-base transition-colors ${
            historySelected
              ? "bg-hover text-hi"
              : "text-dim hover:bg-raised hover:text-hi"
          }`}
        >
          <History size={15} />
          <span className="flex-1 text-left">History</span>
          {pastCount > 0 && (
            <span className="tabular text-xs text-faint">{pastCount}</span>
          )}
          <ChevronRight size={14} className="text-faint" />
        </button>
      </div>
    </nav>
  );
}
