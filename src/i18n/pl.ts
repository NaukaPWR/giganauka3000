// All user-facing UI strings live here. Never hardcode UI text in components.

/** Polish plural form: 1 pytanie, 2–4 pytania, 5+ pytań (12–14 → pytań). */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const d = n % 10;
  const dd = n % 100;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}

const count = (n: number, one: string, few: string, many: string) => `${n} ${plural(n, one, few, many)}`;

export const pl = {
  app: {
    title: "giganauka3000",
  },

  topBar: {
    back: "Wróć",
    level: (n: number) => `Poziom ${n}`,
    xp: (n: number) => `${n} XP`,
    streak: (n: number) => count(n, "dzień", "dni", "dni") + " z rzędu",
    placeholderHint: "XP, poziomy i serie dni pojawią się w etapie M3",
  },

  common: {
    loading: "Wczytuję…",
    questions: (n: number) => count(n, "pytanie", "pytania", "pytań"),
    flashcards: (n: number) => count(n, "fiszka", "fiszki", "fiszek"),
    sections: (n: number) => count(n, "dział", "działy", "działów"),
    mastered: (pct: number) => `${pct}% opanowane`,
    version: (v: string) => `wersja ${v}`,
    close: "Zamknij",
  },

  library: {
    title: "Biblioteka",
    empty: "Brak paczek — zaimportuj plik .gnpack",
    emptyHint: "Kliknij „Wgraj paczkę” albo przeciągnij plik .gnpack na okno.",
    import: "Wgraj paczkę",
    importing: "Wgrywam paczkę…",
    dropHint: "Upuść plik .gnpack, aby go wgrać",
    imported: (title: string) => `Wgrano paczkę „${title}”`,
    dialogTitle: "Wybierz paczkę .gnpack",
    dialogFilter: "Paczka giganauka",
    loadFailed: "Nie udało się wczytać biblioteki.",
    open: (title: string) => `Otwórz paczkę ${title}`,
  },

  importErrors: {
    title: "Nie udało się wgrać paczki",
    notGnpack: (name: string) => `Plik „${name}” nie ma rozszerzenia .gnpack.`,
    cannotRead: "Nie można odczytać pliku.",
    notZip: "To nie jest poprawna paczka .gnpack (plik nie jest archiwum ZIP).",
    noPackJson: "W paczce brakuje pliku pack.json.",
    invalidJson: "Plik pack.json jest uszkodzony (niepoprawny JSON).",
    tooLarge: "Paczka jest za duża po rozpakowaniu.",
    invalid: "Paczka zawiera błędy:",
    notFound: "Nie znaleziono paczki. Mogła zostać usunięta.",
    io: "Błąd zapisu na dysku.",
    unknown: "Nieoczekiwany błąd.",
    moreIssues: (n: number) => `…i ${count(n, "kolejny błąd", "kolejne błędy", "kolejnych błędów")}`,
    issue: {
      schema: (at: string, what: string) => `${at}: ${what}`,
      duplicateSectionId: (at: string, id: string) => `${at}: powtórzone id działu „${id}”`,
      duplicateItemId: (at: string, id: string) => `${at}: powtórzone id pytania „${id}”`,
      unknownSection: (at: string, id: string) => `${at}: nieznany dział „${id}”`,
      correctOutOfRange: (at: string, idx: string) => `${at}: poprawna odpowiedź ${idx} wskazuje nieistniejącą opcję`,
      missingFile: (at: string, file: string) => `${at}: brak pliku „${file}” w paczce`,
      unsafePath: (at: string) => `niebezpieczna ścieżka w archiwum: ${at}`,
      emptyRange: (at: string, name: string) => `${at}: zakres zmiennej ${name} jest pusty (min musi być mniejsze od max)`,
      formulaChars: (at: string, ch: string) => `${at}: niedozwolony znak „${ch}” we wzorze`,
      formulaSymbols: (at: string, names: string) => `${at}: nieznane symbole we wzorze: ${names} (dodaj je do variables)`,
    },
    /** JSON Schema keyword → description of the problem. */
    schemaKeyword: {
      required: "brakuje wymaganego pola",
      type: "zły typ wartości",
      const: "niepoprawna wartość (np. nieobsługiwany format paczki)",
      enum: "niedozwolona wartość",
      pattern: "niepoprawny format tekstu",
      format: "niepoprawny format (np. daty)",
      minItems: "za mało elementów",
      maxItems: "za dużo elementów",
      minLength: "pusty tekst",
      uniqueItems: "powtórzone elementy",
      minimum: "za mała wartość",
      maximum: "za duża wartość",
      additionalProperties: "nieznane pole",
      unevaluatedProperties: "nieznane pole dla tego typu pytania",
      oneOf: "pytanie nie pasuje do swojego typu",
      fallback: "niezgodne ze schematem",
    } as Record<string, string>,
  },

  pack: {
    wholePack: "Cała paczka",
    notes: "Notatki",
    flashcards: "Fiszki",
    quiz: "Quiz",
    ungrouped: "Pozostałe działy",
    loadFailed: "Nie udało się otworzyć paczki.",
    backToLibrary: "Biblioteka",
  },

  notes: {
    empty: "Ten dział nie ma notatek.",
    loadFailed: "Nie udało się wczytać notatek.",
    practiceQuiz: "Przećwicz ten dział: quiz",
    practiceFlashcards: "Fiszki z tego działu",
  },

  study: {
    progress: (i: number, n: number) => `${i} / ${n}`,
    finish: "Zakończ",
    next: "Dalej",
    nextHint: "Enter",
    empty: "W tym zakresie nie ma pytań tego rodzaju.",
    rateBad: "Nie umiem",
    rateAlmost: "Prawie",
    rateGood: "Umiem",
    rateQuestion: "Jak Ci poszło?",
    saveFailed: "Nie udało się zapisać postępu.",
  },

  flashcards: {
    title: "Fiszki",
    flip: "Odwróć",
    flipHint: "Spacja — odwróć kartę",
    rateHint: "1 — nie umiem · 2 — prawie · 3 — umiem",
    front: "Pytanie",
    back: "Odpowiedź",
  },

  quiz: {
    title: "Quiz",
    check: "Sprawdź",
    singleHint: "Wybierz jedną odpowiedź (klawisze 1–9, Enter — sprawdź)",
    multiHint: "Zaznacz wszystkie poprawne odpowiedzi (klawisze 1–9, Enter — sprawdź)",
    correct: "Dobrze!",
    wrong: "Niestety źle.",
    explanation: "Wyjaśnienie",
    orderHint: "Ułóż kroki w poprawnej kolejności: przeciągnij je albo użyj strzałek.",
    moveUp: "Przesuń wyżej",
    moveDown: "Przesuń niżej",
    correctOrder: "Poprawna kolejność",
    openPlaceholder: "Napisz swoją odpowiedź (możesz też odpowiedzieć w myślach)…",
    showModel: "Pokaż wzorzec",
    modelAnswer: "Wzorcowa odpowiedź",
    keyPoints: "Kluczowe punkty — odhacz te, które masz w odpowiedzi",
    keyPointsCount: (done: number, total: number) => `Masz ${done} z ${total}`,
    foundAuto: "znalezione w Twojej odpowiedzi",
    formulaHint: "Wpisz wzór: mnożenie *, dzielenie /, potęga ^, pierwiastek sqrt(x). Enter — sprawdź.",
    formulaPlaceholder: "np. U*I",
    variables: "Zmienne (kliknij, żeby wstawić):",
    functionsHint: "Funkcje: sqrt, sin, cos, tan, ln, log10, exp, abs. Stałe: pi, e.",
    preview: "Podgląd:",
    yourFormula: "Twój wzór",
    correctFormula: "Poprawny wzór",
    numericHint: "Wpisz wynik. Działa przecinek dziesiętny, a pole liczy też działania, np. sqrt(3)*400*10. Enter — sprawdź.",
    numericPlaceholder: "np. 4,5",
    yourAnswer: "Twoja odpowiedź",
    correctAnswer: "Poprawny wynik",
    deviation: (pct: string) => `odchyłka ${pct}`,
    tolerance: (pct: string) => `dopuszczalne ±${pct}`,
    prefixHint: "Liczba się zgadza, ale z innym przedrostkiem jednostki. Sprawdź k, M, m, µ.",
    solution: "Rozwiązanie",
    mathErrors: {
      empty: "Najpierw coś wpisz.",
      syntax: "Nie rozumiem tego zapisu. Sprawdź nawiasy i operatory.",
      unknown: (symbols: string, available: string) => `Nieznane symbole: ${symbols}. Dostępne zmienne: ${available}.`,
      unknownNumeric: (symbols: string) => `Wpisz liczbę albo działanie na liczbach (nieznane: ${symbols}).`,
      unsupported: (what: string) => `Tego nie da się tu użyć: ${what}`,
      notANumber: "Tego nie da się policzyć (np. dzielenie przez zero).",
      broken: "Tego pytania nie da się sprawdzić, bo w paczce jest błąd. Pomiń je.",
    },
    comingSoonTitle: "Wkrótce",
    comingSoon: (typeName: string, stage: string) => `Pytania typu „${typeName}” pojawią się w etapie ${stage}.`,
    skip: "Pomiń",
    typeNames: {
      hotspot: "wskaż na obrazku",
      fill_schematic: "uzupełnij schemat",
      sketch: "szkic",
    } as Record<string, string>,
    typeStages: {
      hotspot: "M5",
      fill_schematic: "M5",
      sketch: "M5",
    } as Record<string, string>,
  },

  summary: {
    title: "Podsumowanie",
    good: "Dobrze",
    almost: "Prawie",
    bad: "Źle",
    skipped: "Pominięte",
    score: (pct: number) => `Wynik: ${pct}%`,
    retryWrong: "Powtórz błędne",
    again: "Jeszcze raz",
    backToPack: "Wróć do paczki",
  },
} as const;
