import { openUrl } from "@tauri-apps/plugin-opener";
import { useMemo, type MouseEvent } from "react";
import { renderMarkdown } from "../lib/markdown";

interface Props {
  source: string;
  /** Pack directory for resolving relative image paths. */
  packDir: string | null;
  inline?: boolean;
  className?: string;
}

/** Sanitized Markdown + LaTeX. External links open in the system browser. */
export function Markdown({ source, packDir, inline = false, className }: Props) {
  const html = useMemo(() => renderMarkdown(source, packDir, inline), [source, packDir, inline]);

  function onClick(e: MouseEvent<HTMLElement>) {
    const link = (e.target as HTMLElement).closest("a");
    if (!link) return;
    e.preventDefault();
    const href = link.getAttribute("href");
    if (href && link.dataset.external === "true") void openUrl(href);
  }

  const Tag = inline ? "span" : "div";
  return (
    <Tag
      className={["md", inline ? "md-inline" : "", className ?? ""].join(" ").trim()}
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
