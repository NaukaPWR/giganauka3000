import { describe, expect, it } from "vitest";
import demoPack from "../../examples/demo/pack.json";
import type { FormulaItem } from "./types";
import { gradeFormula, gradeNumeric, normalizeInput, parseSafe, readNumber, symbolTex, toTex } from "./mathcheck";

const parallel = { answer: "R1*R2/(R1+R2)", variables: { R1: [1, 1000] as [number, number], R2: [1, 1000] as [number, number] } };
const power = {
  answer: "sqrt(3)*U*I*cos(phi)",
  variables: { U: [100, 1000] as [number, number], I: [1, 100] as [number, number], phi: [0, 1.5] as [number, number] },
};

function correct(input: string, item: Pick<FormulaItem, "answer" | "variables"> = parallel): boolean | string {
  const r = gradeFormula(input, item);
  return r.kind === "graded" ? r.correct : r.kind === "error" ? r.error.kind : r.kind;
}

describe("normalizeInput", () => {
  it("converts typed symbols and the Polish decimal comma", () => {
    expect(normalizeInput("0,5·U×I")).toBe("0.5*U*I");
    expect(normalizeInput("√3 · U · I · cos φ")).toBe("sqrt(3) * U * I * cos phi");
    expect(normalizeInput("√(R1²+R2²)")).toBe("sqrt(R1^2+R2^2)");
    expect(normalizeInput("sqrt(0,5)")).toBe("sqrt(0.5)");
    expect(normalizeInput("log(8,2)")).toBe("log(8,2)");
  });
});

describe("gradeFormula", () => {
  it("accepts equivalent forms", () => {
    expect(correct("R1*R2/(R1+R2)")).toBe(true);
    expect(correct("1/(1/R1+1/R2)")).toBe(true);
    expect(correct("R2 R1 / (R2 + R1)")).toBe(true);
    expect(correct("r1*r2/(r1+r2)")).toBe(true);
    expect(correct("√3·U·I·cos(φ)", power)).toBe(true);
    expect(correct("3^0.5*I*U*cos(phi)", power)).toBe(true);
    expect(correct("U(I*sqrt(3))cos(phi)", power)).toBe(true);
  });

  it("rejects wrong formulas", () => {
    expect(correct("R1+R2")).toBe(false);
    expect(correct("R1*R2/(R1-R2)")).toBe(false);
    expect(correct("U*I*cos(phi)", power)).toBe(false);
    expect(correct("sqrt(3)*U*I*sin(phi)", power)).toBe(false);
  });

  it("reports input errors instead of grading", () => {
    expect(correct("")).toBe("empty");
    expect(correct("R1*(R2")).toBe("syntax");
    expect(correct("R1*R3")).toBe("unknown");
    expect(correct("R1 == R2")).toBe("unsupported");
    expect(correct("x = 5")).toBe("unsupported");
    expect(correct("[1,2]")).toBe("unsupported");
    expect(correct("evaluate(\"1\")")).toBe("unsupported");
    expect(correct("R1!")).toBe("unsupported");
    expect(correct("R1 mod R2")).toBe("unsupported");
  });

  it("lists the unknown symbols", () => {
    const r = parseSafe("Rx + R1 + foo(R2)", ["R1", "R2"]);
    expect(r).toEqual({ ok: false, error: { kind: "unknown", symbols: ["Rx", "foo"] } });
  });
});

describe("toTex", () => {
  it("subscripts indices and uses Greek letters", () => {
    expect(symbolTex("R1")).toBe("R_{1}");
    expect(symbolTex("U_L")).toBe("U_{L}");
    expect(symbolTex("phi")).toBe("\\varphi");
    const r = parseSafe("0,5*R1", ["R1"]);
    expect(r.ok && toTex(r.node)).toBe("0{,}5\\cdot R_{1}");
  });
});

describe("readNumber", () => {
  it("reads Polish-formatted numbers", () => {
    expect(readNumber("4")).toEqual({ ok: true, value: 4, isExpression: false });
    expect(readNumber("5,543")).toEqual({ ok: true, value: 5.543, isExpression: false });
    expect(readNumber("5 543")).toEqual({ ok: true, value: 5543, isExpression: false });
    expect(readNumber("-1,5e3")).toEqual({ ok: true, value: -1500, isExpression: false });
  });

  it("works as a calculator", () => {
    const r = readNumber("sqrt(3)*400*10*0,8/1000");
    expect(r.ok && r.value).toBeCloseTo(5.5426, 3);
    expect(r.ok && r.isExpression).toBe(true);
  });

  it("rejects symbols and garbage", () => {
    expect(readNumber("U*2").ok).toBe(false);
    expect(readNumber("abc").ok).toBe(false);
    expect(readNumber("").ok).toBe(false);
    expect(readNumber("1/0").ok).toBe(false);
  });
});

describe("gradeNumeric", () => {
  const item = { answer: 5.543, tolerance: 0.01 };
  it("applies the relative tolerance", () => {
    expect(gradeNumeric(5.54, item).outcome).toBe("good");
    expect(gradeNumeric(5.59, item).outcome).toBe("good");
    expect(gradeNumeric(5.7, item).outcome).toBe("bad");
  });
  it("detects a wrong unit prefix", () => {
    expect(gradeNumeric(5543, item)).toMatchObject({ outcome: "almost", prefixHint: true });
    expect(gradeNumeric(0.005543, item)).toMatchObject({ outcome: "almost", prefixHint: true });
  });
  it("uses absTolerance near zero", () => {
    expect(gradeNumeric(0.0004, { answer: 0, absTolerance: 0.001 }).outcome).toBe("good");
    expect(gradeNumeric(0.01, { answer: 0, absTolerance: 0.001 }).outcome).toBe("bad");
  });
});

describe("demo pack", () => {
  it("every formula answer is graded correct against itself", () => {
    const formulas = demoPack.items.filter((i) => i.type === "formula") as unknown as FormulaItem[];
    expect(formulas.length).toBeGreaterThan(0);
    for (const f of formulas) expect(correct(f.answer, f), f.id).toBe(true);
  });
});
