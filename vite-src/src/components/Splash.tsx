import { AlertTriangle } from "lucide-react";
import { BeaconMark } from "./ui";

export function StartingSplash({ elapsedMs }: { elapsedMs: number }) {
  return (
    <div className="flex flex-1 items-center justify-center">
      <div className="flex flex-col items-center text-center">
        <div className="relative mb-5 flex h-14 w-14 items-center justify-center">
          <span className="absolute inset-0 animate-ring rounded-full border border-lamp/60" />
          <span
            className="absolute inset-0 animate-ring rounded-full border border-lamp/40"
            style={{ animationDelay: "1.2s" }}
          />
          <BeaconMark size={28} />
        </div>
        <p className="text-lg font-semibold text-hi">Starting Beacon</p>
        <p className="mt-1 max-w-[320px] text-sm text-dim">
          {elapsedMs < 8000
            ? "Getting the local server ready."
            : elapsedMs < 20000
              ? "Still starting. The first launch can take a few extra seconds."
              : "This is taking longer than usual. Close Beacon and open it again. If it keeps happening, the log is at %LOCALAPPDATA%\\Beacon\\logs\\server.log."}
        </p>
      </div>
    </div>
  );
}

export function SetupError({ message }: { message: string }) {
  return (
    <div className="flex flex-1 items-center justify-center px-8">
      <div className="max-w-[560px] text-center">
        <AlertTriangle size={26} className="mx-auto mb-3 text-bad" />
        <p className="text-lg font-semibold text-hi">Beacon couldn't start</p>
        <p className="selectable mt-1 whitespace-pre-wrap break-words text-left text-sm text-dim">{message}</p>
      </div>
    </div>
  );
}
