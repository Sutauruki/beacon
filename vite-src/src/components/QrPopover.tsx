import { useEffect, useMemo, useRef } from "react";
import qrcode from "qrcode-generator";
import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "./ui";
import { useToast } from "./Toasts";

const QUIET_ZONE = 4; // modules of blank border the QR spec asks for

/** A QR code as one SVG path (crisp at any size, no image files needed). */
export function qrSvgPath(text: string): { path: string; size: number } {
  const qr = qrcode(0, "M"); // 0 = pick the smallest version that fits; M = ~15% error correction
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) path += `M${col + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  return { path, size: n + QUIET_ZONE * 2 };
}

/** Popover under the link bar: scan it with a phone to open the tunnel there. */
export default function QrPopover({ url, onClose }: { url: string; onClose: () => void }) {
  const { toast } = useToast();
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const qr = useMemo(() => qrSvgPath(url), [url]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    }
    function onDown(e: MouseEvent) {
      // The button that opens this popover handles its own toggling.
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest("[data-qr-toggle]")) {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="QR code for the tunnel link"
      className="absolute right-0 top-full z-30 mt-2 w-[272px] animate-view-in rounded-lg border border-line-strong bg-raised p-4 shadow-[0_12px_32px_rgb(0_0_0/0.4)]"
    >
      {/* Always dark on white, whatever the app theme: that's what cameras read best */}
      <div className="rounded-md bg-white p-1">
        <svg
          viewBox={`0 0 ${qr.size} ${qr.size}`}
          shapeRendering="crispEdges"
          role="img"
          aria-label={`QR code for ${url}`}
          className="block h-auto w-full"
        >
          <path d={qr.path} fill="#000" />
        </svg>
      </div>
      <p className="mt-3 text-base font-medium text-hi">Open it on your phone</p>
      <p className="mt-0.5 text-sm text-dim">
        Point the camera at the code. The link is public, so your phone doesn't need to be on the same Wi-Fi.
      </p>
      <p className="selectable mt-2 break-all font-mono text-[11px] text-faint">{url}</p>
      <Button
        className="mt-3 h-7 w-full text-sm"
        onClick={() => {
          void navigator.clipboard.writeText(url);
          setCopied(true);
          toast("Link copied");
          setTimeout(() => setCopied(false), 1800);
        }}
      >
        {copied ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
        Copy link
      </Button>
    </div>
  );
}
