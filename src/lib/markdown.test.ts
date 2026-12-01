import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (p: string) => `asset://${p}`, invoke: vi.fn() }));

const { createMarkdown } = await import("./markdown");
const md = createMarkdown();

describe("math plugin", () => {
  it("renders inline and display math", () => {
    expect(md.render("Prawo $U = R I$ obowiązuje.")).toContain('class="katex"');
    const block = md.render("Wzór:\n\n$$\nU_2 = U \\frac{R_2}{R_1+R_2}\n$$\n\nKoniec.");
    expect(block).toContain('class="math-block"');
    expect(block).toContain("katex-display");
    expect(block).toContain("<p>Koniec.</p>");
    expect(md.render("$$U = R \\cdot I$$")).toContain('class="math-block"');
  });

  it("leaves prices and escaped dollars alone", () => {
    expect(md.render("Kosztuje $5 a potem $10.")).not.toContain("katex");
    expect(md.render("Znak \\$ nie jest wzorem $")).not.toContain("katex");
  });

  it("renders math in tables", () => {
    const html = md.render("| a | b |\n|---|---|\n| $R_z = R_1 + R_2$ | x |");
    expect(html).toContain("<table>");
    expect(html).toContain("katex");
  });
});
