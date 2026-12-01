import katex from "katex";
import { useMemo } from "react";

interface Props {
  tex: string;
  display?: boolean;
  className?: string;
}

/** Renders a LaTeX string with KaTeX (errors are shown inline, never thrown). */
export function MathTex({ tex, display = false, className }: Props) {
  const html = useMemo(
    () => katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" }),
    [tex, display],
  );
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}
