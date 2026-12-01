import { packFileUrl } from "../lib/api";
import type { SymbolInfo } from "../symbols/symbols";

interface Props {
  symbol: SymbolInfo;
  packDir: string;
  className?: string;
}

/** Drawing of a schematic symbol: built-in SVG, the pack's own image, or a placeholder. */
export function SymbolIcon({ symbol, packDir, className }: Props) {
  const cls = ["symbol-icon", className ?? ""].join(" ").trim();
  if (symbol.kind === "image") return <img className={cls} src={packFileUrl(packDir, symbol.image)} alt="" draggable={false} />;
  if (symbol.kind === "unknown") {
    return (
      <svg className={cls} viewBox="0 0 80 60" aria-hidden="true">
        <rect x="16" y="14" width="48" height="32" rx="4" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="4 3" />
        <text x="40" y="31" fontSize="16" textAnchor="middle" dominantBaseline="central" fill="currentColor">
          ?
        </text>
      </svg>
    );
  }
  return (
    <svg
      className={cls}
      viewBox="0 0 80 60"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      // Static markup from src/symbols/builtin.ts, not from packs.
      dangerouslySetInnerHTML={{ __html: symbol.markup }}
    />
  );
}
