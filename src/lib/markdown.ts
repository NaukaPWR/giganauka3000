// Markdown + LaTeX rendering for notes and question texts.
// markdown-it runs with html: true (notes use <sub>/<sup> etc.), so the output is always sanitized with DOMPurify.
import DOMPurify from "dompurify";
import katex from "katex";
import markdownIt, { type MarkdownIt, type StateBlock, type StateInline } from "markdown-it";
import { packFileUrl } from "./api";

function renderMath(tex: string, displayMode: boolean): string {
  return katex.renderToString(tex, { displayMode, throwOnError: false, output: "html" });
}

/** `$...$` inline math and `$$...$$` display math (also inline within a paragraph). */
function mathInline(state: StateInline, silent: boolean): boolean {
  const src = state.src;
  const start = state.pos;
  if (src[start] !== "$" || (start > 0 && src[start - 1] === "\\")) return false;

  const display = src[start + 1] === "$";
  const open = display ? 2 : 1;
  let end = start + open;
  for (;;) {
    end = src.indexOf(display ? "$$" : "$", end);
    if (end === -1) return false;
    if (src[end - 1] !== "\\") break;
    end += 1;
  }
  const content = src.slice(start + open, end);
  if (!content.trim()) return false;
  // Pandoc rule for single dollars: no space just inside the delimiters, no digit right after ("$5 and $10").
  if (!display && (/^\s|\s$/.test(content) || /\d/.test(src[end + 1] ?? ""))) return false;

  if (!silent) {
    const token = state.push(display ? "math_display_inline" : "math_inline", "math", 0);
    token.content = content;
  }
  state.pos = end + open;
  return true;
}

/** Block `$$ ... $$`, on one line or spanning several. */
function mathBlock(state: StateBlock, startLine: number, endLine: number, silent: boolean): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine];
  let max = state.eMarks[startLine];
  if (state.src.slice(pos, pos + 2) !== "$$") return false;

  let firstLine = state.src.slice(pos + 2, max);
  let content: string;
  let line = startLine;
  if (firstLine.trim().endsWith("$$")) {
    content = firstLine.trim().slice(0, -2);
  } else {
    const lines = [firstLine];
    let found = false;
    while (++line < endLine) {
      pos = state.bMarks[line] + state.tShift[line];
      max = state.eMarks[line];
      if (pos < max && state.tShift[line] < state.blkIndent) break;
      const text = state.src.slice(pos, max);
      if (text.trim().endsWith("$$")) {
        lines.push(text.trim().slice(0, -2));
        found = true;
        break;
      }
      lines.push(text);
    }
    if (!found) return false;
    content = lines.join("\n");
  }
  if (silent) return true;
  state.line = line + 1;
  const token = state.push("math_block", "math", 0);
  token.block = true;
  token.content = content;
  token.map = [startLine, state.line];
  return true;
}

export function createMarkdown(): MarkdownIt {
  const md = markdownIt({ html: true, linkify: true, typographer: false });
  md.inline.ruler.after("escape", "math_inline", mathInline);
  md.block.ruler.after("blockquote", "math_block", mathBlock, { alt: ["paragraph", "reference", "blockquote", "list"] });
  md.renderer.rules.math_inline = (tokens, idx) => renderMath(tokens[idx].content, false);
  md.renderer.rules.math_display_inline = (tokens, idx) => renderMath(tokens[idx].content, true);
  md.renderer.rules.math_block = (tokens, idx) => `<div class="math-block">${renderMath(tokens[idx].content, true)}</div>\n`;
  return md;
}

const md = createMarkdown();

/** Pack directory used by the sanitize hook while a render is in progress. */
let currentPackDir: string | null = null;
const EXTERNAL = /^(https?:|mailto:)/i;

let hooksInstalled = false;
function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "IMG") {
      const src = node.getAttribute("src") ?? "";
      // Relative paths point into the pack (assets/...); anything else is dropped (the app is offline).
      if (currentPackDir && src && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith("/") && !src.includes("..")) {
        node.setAttribute("src", packFileUrl(currentPackDir, src.replace(/^\.\//, "")));
      } else if (!src.startsWith("data:")) {
        node.removeAttribute("src");
      }
      node.setAttribute("loading", "lazy");
    }
    if (node.tagName === "A") {
      const href = node.getAttribute("href") ?? "";
      if (EXTERNAL.test(href)) {
        node.setAttribute("data-external", "true");
      } else {
        node.removeAttribute("href");
      }
    }
  });
}

/** Renders Markdown with LaTeX to sanitized HTML. `packDir` resolves relative image paths. */
export function renderMarkdown(source: string, packDir: string | null, inline = false): string {
  installHooks();
  currentPackDir = packDir;
  try {
    const html = inline ? md.renderInline(source) : md.render(source);
    return DOMPurify.sanitize(html, { ADD_ATTR: ["loading"], FORBID_TAGS: ["style", "form", "input", "button"] });
  } finally {
    currentPackDir = null;
  }
}
