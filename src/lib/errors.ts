// Maps errors from the Rust core to Polish messages from src/i18n/pl.ts.
import { pl } from "../i18n/pl";
import { isPackError } from "./api";
import type { Issue } from "./types";

const t = pl.importErrors;

export function issueMessage(issue: Issue): string {
  const d = issue.detail ?? "";
  switch (issue.kind) {
    case "schema":
      return t.issue.schema(issue.at, t.schemaKeyword[d] ?? t.schemaKeyword.fallback);
    case "duplicateSectionId":
      return t.issue.duplicateSectionId(issue.at, d);
    case "duplicateItemId":
      return t.issue.duplicateItemId(issue.at, d);
    case "unknownSection":
      return t.issue.unknownSection(issue.at, d);
    case "correctOutOfRange":
      return t.issue.correctOutOfRange(issue.at, d);
    case "missingFile":
      return t.issue.missingFile(issue.at, d);
    case "unsafePath":
      return t.issue.unsafePath(issue.at);
    case "emptyRange":
      return t.issue.emptyRange(issue.at, d);
    case "formulaChars":
      return t.issue.formulaChars(issue.at, d);
    case "formulaSymbols":
      return t.issue.formulaSymbols(issue.at, d);
    case "gradingStart":
      return t.issue.gradingStart(issue.at);
    case "gradingOrder":
      return t.issue.gradingOrder(issue.at, d);
    case "noCorrectRegion":
      return t.issue.noCorrectRegion(issue.at);
    case "outsidePicture":
      return t.issue.outsidePicture(issue.at);
    case "unknownSymbol":
      return t.issue.unknownSymbol(issue.at, d);
    case "answerNotInPalette":
      return t.issue.answerNotInPalette(issue.at, d);
    case "duplicateSlotId":
      return t.issue.duplicateSlotId(issue.at, d);
  }
}

export interface ErrorView {
  message: string;
  details: string[];
}

const MAX_DETAILS = 8;

export function describeError(e: unknown): ErrorView {
  if (!isPackError(e)) {
    return { message: t.unknown, details: typeof e === "string" ? [e] : [] };
  }
  switch (e.code) {
    case "invalid": {
      const lines = e.issues.slice(0, MAX_DETAILS).map(issueMessage);
      if (e.issues.length > MAX_DETAILS) lines.push(t.moreIssues(e.issues.length - MAX_DETAILS));
      return { message: t.invalid, details: lines };
    }
    case "cannotRead":
    case "invalidJson":
    case "io":
      return { message: t[e.code], details: [e.detail] };
    default:
      return { message: t[e.code], details: [] };
  }
}
