import { pl } from "../../i18n/pl";
import type { MathError } from "../../lib/mathcheck";

/** Polish message for a math input error. `variables` is null for numeric answers. */
export function mathErrorMessage(error: MathError, variables: readonly string[] | null): string {
  const m = pl.quiz.mathErrors;
  switch (error.kind) {
    case "empty":
      return m.empty;
    case "syntax":
      return variables ? m.syntax : m.notANumber;
    case "unknown":
      return variables ? m.unknown(error.symbols.join(", "), variables.join(", ")) : m.unknownNumeric(error.symbols.join(", "));
    case "unsupported":
      return m.unsupported(error.what);
  }
}
