// Safe parsing and checking of math input for the `formula` and `numeric` question types.
//
// Student input is parsed with math.js and only a small whitelist of node types, operators and
// functions is accepted (the same list as `_FUNCS` in tools/validate_pack.py and FUNCTIONS in
// src-tauri/src/validate.rs). Nothing outside the whitelist is ever evaluated.
import {
  all,
  create,
  type ConstantNode,
  type FunctionNode,
  type MathNode,
  type OperatorNode,
  type ParenthesisNode,
  type SymbolNode,
} from "mathjs";
import type { FormulaItem, NumericItem, Outcome } from "./types";

const math = create(all, { predictable: true });

/** Functions a formula may use. Keep in sync with validate_pack.py and validate.rs. */
export const FUNCTIONS = [
  "sqrt", "exp", "log", "ln", "log10", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "abs",
] as const;
const FUNCTION_SET: ReadonlySet<string> = new Set(FUNCTIONS);
const CONSTANTS: ReadonlySet<string> = new Set(["pi", "e"]);
const OPERATORS: ReadonlySet<string> = new Set(["add", "subtract", "multiply", "divide", "pow", "unaryMinus", "unaryPlus"]);

export type MathError =
  | { kind: "empty" }
  | { kind: "syntax" }
  | { kind: "unknown"; symbols: string[] }
  | { kind: "unsupported"; what: string };

export type ParseResult = { ok: true; node: MathNode } | { ok: false; error: MathError };

// ------------------------------------------------------------------ input normalization

const GREEK_CHARS: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", η: "eta", θ: "theta", λ: "lambda", μ: "mu",
  ρ: "rho", σ: "sigma", τ: "tau", φ: "phi", ϕ: "phi", ψ: "psi", ω: "omega", Δ: "Delta", Φ: "Phi", Ω: "Omega",
  π: "pi",
};

/**
 * Turns what people actually type into math.js syntax: Unicode operators and Greek letters,
 * √x, x², and the Polish decimal comma (but not commas separating function arguments).
 */
export function normalizeInput(text: string, opts: { thousandsSpaces?: boolean } = {}): string {
  let s = text.replace(/[   ]/g, " ").trim();
  if (opts.thousandsSpaces) s = s.replace(/(\d) (?=\d{3}(?!\d))/g, "$1");
  s = s
    .replace(/[·⋅×∙]/g, "*")
    .replace(/[÷∶:]/g, "/")
    .replace(/[−–]/g, "-")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/[αβγδεηθλμρσςτφϕψωΔΦΩπ]/g, (c) => ` ${GREEK_CHARS[c] ?? c} `)
    .replace(/√\s*\(/g, "sqrt(")
    .replace(/√\s*([A-Za-z_][A-Za-z0-9_]*|\d+(?:[.,]\d+)?)/g, "sqrt($1)");
  return decimalCommas(s).replace(/\s+/g, " ").trim();
}

/**
 * "0,5" → "0.5". The only whitelisted function with two arguments is log(x, base), so inside its
 * parentheses a comma stays an argument separator.
 */
function decimalCommas(s: string): string {
  const calls: boolean[] = [];
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(") calls.push(/(^|[^A-Za-z0-9_])log\s*$/.test(out));
    else if (c === ")") calls.pop();
    if (c === "," && /\d/.test(s[i - 1] ?? "") && /\d/.test(s[i + 1] ?? "") && !calls[calls.length - 1]) {
      out += ".";
      continue;
    }
    out += c;
  }
  return out;
}

// ------------------------------------------------------------------ safe parse

/**
 * Parses input and checks it against the whitelist. Variable names are matched case-insensitively
 * when that is unambiguous (`r1` → `R1`), and `U(I+1)` with a variable `U` means multiplication.
 */
export function parseSafe(text: string, variables: readonly string[], opts: { thousandsSpaces?: boolean } = {}): ParseResult {
  const src = normalizeInput(text, opts);
  if (!src) return { ok: false, error: { kind: "empty" } };
  let node: MathNode;
  try {
    node = math.parse(src);
  } catch {
    return { ok: false, error: { kind: "syntax" } };
  }
  const vars = new Set(variables);
  const byLower = new Map<string, string[]>();
  for (const v of variables) byLower.set(v.toLowerCase(), [...(byLower.get(v.toLowerCase()) ?? []), v]);
  const resolveVar = (name: string): string | null => {
    if (vars.has(name)) return name;
    const candidates = byLower.get(name.toLowerCase()) ?? [];
    return candidates.length === 1 ? candidates[0] : null;
  };

  const unknown = new Set<string>();
  // Held in an object: TypeScript does not see assignments made inside the closure below.
  const found: { unsupported: string | null } = { unsupported: null };

  const walk = (n: MathNode): MathNode => {
    switch (n.type) {
      case "ConstantNode": {
        const value = (n as ConstantNode).value;
        if (typeof value !== "number") found.unsupported ??= String(value);
        return n;
      }
      case "SymbolNode": {
        const name = (n as SymbolNode).name;
        const v = resolveVar(name);
        if (v) return v === name ? n : new math.SymbolNode(v);
        if (CONSTANTS.has(name)) return n;
        if (FUNCTION_SET.has(name)) found.unsupported ??= name;
        else unknown.add(name);
        return n;
      }
      case "ParenthesisNode":
        return new math.ParenthesisNode(walk((n as ParenthesisNode).content));
      case "OperatorNode": {
        const op = n as OperatorNode;
        if (!OPERATORS.has(op.fn)) {
          found.unsupported ??= op.op;
          return n;
        }
        return new math.OperatorNode(op.op, op.fn, op.args.map(walk), op.implicit);
      }
      case "FunctionNode": {
        const fnNode = n as FunctionNode;
        const name = fnNode.fn.type === "SymbolNode" ? (fnNode.fn as unknown as SymbolNode).name : null;
        const args = fnNode.args.map(walk);
        if (name === null) {
          found.unsupported ??= "()";
          return n;
        }
        const v = resolveVar(name);
        if (v && args.length === 1) {
          // Implicit multiplication written like a call: U(I+1).
          return new math.OperatorNode("*", "multiply", [new math.SymbolNode(v), new math.ParenthesisNode(args[0])], true);
        }
        if (FUNCTION_SET.has(name)) return new math.FunctionNode(name === "ln" ? "log" : name, args);
        unknown.add(name);
        return n;
      }
      default:
        found.unsupported ??= n.type;
        return n;
    }
  };

  const checked = walk(node);
  if (found.unsupported !== null) return { ok: false, error: { kind: "unsupported", what: found.unsupported } };
  if (unknown.size > 0) return { ok: false, error: { kind: "unknown", symbols: [...unknown].sort() } };
  return { ok: true, node: checked };
}

/** Evaluates a parsed (whitelisted) expression; null when the result is not a finite real number. */
export function evaluate(node: MathNode, scope: Record<string, number> = {}): number | null {
  try {
    const v: unknown = node.compile().evaluate({ ...scope });
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ LaTeX preview

const GREEK_NAMES = new Set([
  "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi",
  "pi", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega",
  "Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Upsilon", "Phi", "Psi", "Omega",
]);
const GREEK_VARIANTS: Record<string, string> = { phi: "varphi", epsilon: "varepsilon" };

function nameTex(part: string): string {
  if (GREEK_NAMES.has(part)) return `\\${GREEK_VARIANTS[part] ?? part}`;
  if (/^\d+$/.test(part) || part.length === 1) return part;
  return `\\mathrm{${part}}`;
}

/** R1 → R_{1}, U_L → U_{L}, phi → \varphi. */
export function symbolTex(name: string): string {
  let base = name;
  let sub = "";
  const u = name.indexOf("_");
  if (u > 0) {
    base = name.slice(0, u);
    sub = name.slice(u + 1);
  } else {
    const m = /^([A-Za-z]+?)(\d+)$/.exec(name);
    if (m) [, base, sub] = m;
  }
  const baseTex = GREEK_NAMES.has(base) || base.length === 1 ? nameTex(base) : base;
  return sub ? `${baseTex}_{${nameTex(sub)}}` : baseTex;
}

export function formatNumberTex(x: number): string {
  return formatNumber(x).replace(/,/g, "{,}").replace(/\s/g, "\\,");
}

/** LaTeX for a parsed expression, with Polish decimal commas and subscripted variable names. */
export function toTex(node: MathNode): string {
  return node.toTex({
    parenthesis: "keep",
    implicit: "hide",
    handler: (n: MathNode) => {
      if (n.type === "SymbolNode") {
        const name = (n as SymbolNode).name;
        // Leading space: mathjs glues the result to commands like \cdot.
        return name === "e" ? " e" : ` ${symbolTex(name)}`;
      }
      if (n.type === "ConstantNode" && typeof (n as ConstantNode).value === "number") {
        return formatNumberTex((n as ConstantNode).value as number);
      }
      return undefined;
    },
  });
}

// ------------------------------------------------------------------ formula

/** Deterministic PRNG so that grading is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function close(a: number, b: number, tol: number): boolean {
  const d = Math.abs(a - b);
  return d <= tol * Math.max(Math.abs(a), Math.abs(b)) || d < 1e-12;
}

export type FormulaResult = { kind: "graded"; correct: boolean; node: MathNode } | { kind: "error"; error: MathError } | { kind: "broken" };

const SAMPLES = 20;

/**
 * Equivalence by substitution: both expressions are evaluated at SAMPLES random points from the
 * variable ranges and must agree within the relative tolerance (default 1e-6).
 */
export function gradeFormula(input: string, item: Pick<FormulaItem, "answer" | "variables" | "tolerance">): FormulaResult {
  const names = Object.keys(item.variables);
  const student = parseSafe(input, names);
  if (!student.ok) return { kind: "error", error: student.error };
  const expected = parseSafe(item.answer, names);
  if (!expected.ok) return { kind: "broken" };
  const tol = item.tolerance ?? 1e-6;
  const rand = mulberry32(0x9e3779b9);
  let valid = 0;
  for (let attempt = 0; attempt < SAMPLES * 3 && valid < SAMPLES; attempt++) {
    const scope: Record<string, number> = {};
    for (const [name, [lo, hi]] of Object.entries(item.variables)) scope[name] = lo + (hi - lo) * rand();
    const e = evaluate(expected.node, scope);
    if (e === null) continue;
    const s = evaluate(student.node, scope);
    if (s === null || !close(e, s, tol)) return { kind: "graded", correct: false, node: student.node };
    valid++;
  }
  if (valid < 5) return { kind: "broken" };
  return { kind: "graded", correct: true, node: student.node };
}

// ------------------------------------------------------------------ numeric

export function formatNumber(x: number): string {
  return new Intl.NumberFormat("pl-PL", { maximumSignificantDigits: 6 }).format(x);
}

/** Reads a number or a variable-free expression (a calculator), e.g. "5,54", "5 543", "sqrt(3)*400*10*0,8/1000". */
export function readNumber(input: string): { ok: true; value: number; isExpression: boolean } | { ok: false; error: MathError } {
  const parsed = parseSafe(input, [], { thousandsSpaces: true });
  if (!parsed.ok) return parsed;
  const value = evaluate(parsed.node);
  if (value === null) return { ok: false, error: { kind: "syntax" } };
  const node = parsed.node;
  const isPlain =
    node.type === "ConstantNode" ||
    (node.type === "OperatorNode" && (node as OperatorNode).fn === "unaryMinus" && (node as OperatorNode).args[0].type === "ConstantNode");
  return { ok: true, value, isExpression: !isPlain };
}

export interface NumericResult {
  outcome: Outcome;
  /** The value matches only after a power-of-1000 rescale: most likely a wrong unit prefix. */
  prefixHint: boolean;
  /** Relative deviation from the answer, when the answer is not zero. */
  deviation: number | null;
}

const PREFIX_FACTORS = [1e3, 1e-3, 1e6, 1e-6, 1e9, 1e-9];

export function gradeNumeric(value: number, item: Pick<NumericItem, "answer" | "tolerance" | "absTolerance">): NumericResult {
  const a = item.answer;
  const tol = item.tolerance ?? 0.01;
  const absTol = item.absTolerance ?? 0;
  const ok = (v: number) => Math.abs(v - a) <= Math.max(tol * Math.abs(a), absTol);
  const deviation = a !== 0 ? (value - a) / Math.abs(a) : null;
  if (ok(value)) return { outcome: "good", prefixHint: false, deviation };
  if (a !== 0 && PREFIX_FACTORS.some((f) => ok(value * f))) return { outcome: "almost", prefixHint: true, deviation };
  return { outcome: "bad", prefixHint: false, deviation };
}
