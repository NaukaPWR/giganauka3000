// Drawings of the built-in symbol library (ids and names: schema/symbols.json).
// Every symbol is SVG markup for a 80×60 viewBox, drawn with currentColor; two-terminal
// elements have their leads at (0,30) and (80,30) so they line up in schematic gaps.

const LEADS = "M0 30H20 M60 30H80";
const lines = (d: string) => `<path d="${d}"/>`;
const circle = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const rect = (x: number, y: number, w: number, h: number) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`;
const label = (x: number, y: number, text: string, size = 14) =>
  `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle" dominant-baseline="central" fill="currentColor" stroke="none" font-weight="700">${text}</text>`;

const meter = (letter: string) => lines("M0 30H24 M56 30H80") + circle(40, 30, 16) + label(40, 31, letter, 17);
const switchBase = "M0 30H24 M56 30H80 M24 30 L54 15";
const converter = (topLeft: string, bottomRight: string) => lines("M0 30H16 M64 30H80") + rect(16, 12, 48, 36) + lines("M16 48 L64 12") + topLeft + bottomRight;
const DC_TL = lines("M22 19h11 M22 23h11");
const AC_TL = lines("M22 21 q3 -5 6 0 t6 0");
const DC_BR = lines("M47 37h11 M47 41h11");
const AC_BR = lines("M46 39 q3 -5 6 0 t6 0");
const diode = "M0 30H28 M52 30H80 M28 18V42 L52 30 Z";

export const BUILTIN_SYMBOLS: Record<string, string> = {
  rezystor: lines(LEADS) + rect(20, 22, 40, 16),
  rezystor_reg: lines(LEADS) + rect(20, 22, 40, 16) + lines("M22 48 L58 12 M51 12 H58 V19"),
  cewka: lines("M0 30H16 M64 30H80 M16 30 a6 6 0 0 1 12 0 a6 6 0 0 1 12 0 a6 6 0 0 1 12 0 a6 6 0 0 1 12 0"),
  kondensator: lines("M0 30H36 M44 30H80 M36 15V45 M44 15V45"),
  kondensator_el: lines("M0 30H36 M45 30H80 M36 15V45 M49 15 Q41 30 49 45 M26 14h7 M29.5 10.5v7"),
  zrodlo_dc: lines("M0 30H24 M56 30H80") + circle(40, 30, 16) + lines("M29 30h7 M32.5 26.5v7 M45 30h7"),
  zrodlo_ac: lines("M0 30H24 M56 30H80") + circle(40, 30, 16) + lines("M30 30 q5 -10 10 0 t10 0"),
  zrodlo_pradowe: lines("M0 30H24 M56 30H80") + circle(40, 30, 16) + lines("M30 30H50 M45 25 L50 30 L45 35"),
  akumulator: lines("M0 30H30 M50 30H80 M30 16V44 M36 23V37 M44 16V44 M50 23V37"),
  uziemienie: lines("M40 4V30 M24 30H56 M29 38H51 M34 46H46"),
  dioda: lines(diode + " M52 18V42"),
  dioda_zenera: lines(diode + " M47 15 L52 18 V42 L57 45"),
  led: lines(diode + " M52 18V42 M44 13 L52 5 M47 5 H52 V10 M53 17 L61 9 M56 9 H61 V14"),
  tranzystor_npn: circle(44, 30, 20) + lines("M0 30H34 M34 18V42 M34 25 L52 14 V2 M34 35 L52 46 V58 M44 45 L52 46 L48 39"),
  tranzystor_mosfet: lines("M0 40H28 M28 22V40 M34 18V25 M34 27V33 M34 35V42 M34 21H52V4 M34 39H52V56 M34 30H52V39 M39 26 L34 30 L39 34"),
  tyrystor: lines(diode + " M52 18V42 M50 34 L62 48 H72"),
  lacznik: lines(switchBase) + circle(56, 30, 2),
  bezpiecznik: rect(20, 23, 40, 14) + lines("M0 30H80"),
  wylacznik: lines(switchBase + " M52 25 L60 35 M60 25 L52 35"),
  rozlacznik: lines(switchBase + " M56 23V37"),
  rcd: lines("M0 30H14 M66 30H80") + rect(14, 12, 52, 36) + label(40, 31, "ΔI"),
  spd: lines("M0 30H26 M54 30H80") + rect(26, 12, 28, 36) + lines("M44 16 L35 31 H45 L36 44 M36 44 L36 38 M36 44 L41 41"),
  zabezp_dc: lines(switchBase + " M52 25 L60 35 M60 25 L52 35") + label(26, 46, "DC", 12),
  zabezp_ac: lines(switchBase + " M52 25 L60 35 M60 25 L52 35") + label(26, 46, "AC", 12),
  transformator: lines("M0 30H18 M62 30H80") + circle(32, 30, 14) + circle(48, 30, 14),
  silnik: meter("M"),
  generator: meter("G"),
  zarowka: lines("M0 30H26 M54 30H80") + circle(40, 30, 14) + lines("M30 20 L50 40 M50 20 L30 40"),
  odbiornik: lines("M0 30H24 M56 30H80") + rect(24, 16, 32, 28) + label(40, 31, "Z"),
  amperomierz: meter("A"),
  woltomierz: meter("V"),
  watomierz: meter("W"),
  licznik: lines("M0 30H14 M66 30H80") + rect(14, 14, 52, 32) + label(40, 31, "kWh", 13),
  licznik_dwukier: lines("M0 30H14 M66 30H80") + rect(14, 10, 52, 40) + label(40, 23, "kWh", 13) + lines("M24 38H56 M28 35 L24 38 L28 41 M52 35 L56 38 L52 41"),
  modul_pv: lines("M0 30H18 M62 30H80") + rect(18, 16, 44, 30) + lines("M18 46 L62 16 M6 2 L16 12 M11 12 H16 V7 M18 2 L28 12 M23 12 H28 V7"),
  falownik: converter(DC_TL, AC_BR),
  prostownik: converter(AC_TL, DC_BR),
  przetwornica_dcdc: converter(DC_TL, DC_BR),
  regulator_mppt: lines("M0 30H12 M68 30H80") + rect(12, 14, 56, 32) + label(40, 31, "MPPT", 13),
  turbina_wiatrowa: circle(40, 24, 3) + lines("M40 27 V58 M32 58H48 M40 21 L40 2 M37.5 25.5 L21 35 M42.5 25.5 L59 35"),
  magazyn_energii: lines("M0 30H16 M64 30H80") + rect(16, 14, 48, 32) + lines("M28 22V38 M34 26V34 M44 22V38 M50 26V34 M24 30H28 M50 30H56"),
  siec: lines("M30 58 L40 6 L50 58 M26 16H54 M28 28H52 M33 42H47 M30 58 L47 42 M50 58 L33 42 M26 16 V22 M54 16 V22"),
};
