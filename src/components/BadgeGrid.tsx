import type { ReactNode } from "react";
import { pl } from "../i18n/pl";
import { badgeViews, formatDate, type BadgeKey } from "../lib/badges";
import type { Badge } from "../lib/types";
import { CardsIcon, CheckIcon, FlameIcon, StarIcon } from "./Icons";

const ICONS: Record<BadgeKey, ReactNode> = {
  streak7: <FlameIcon size={26} />,
  flashcards100: <CardsIcon size={26} />,
  section: <CheckIcon size={26} />,
  xp1000: <StarIcon size={24} />,
  examPassed: <CheckIcon size={26} />,
  examTop: <StarIcon size={24} />,
};

/** All badge kinds: earned ones in color (most recent first), the rest as dashed placeholders. */
export function BadgeGrid({ badges }: { badges: readonly Badge[] }) {
  return (
    <ul className="badge-grid">
      {badgeViews(badges).map((b) => (
        <li key={b.key} className={b.earnedAt ? "badge" : "badge locked"}>
          <span className={`badge-icon badge-icon-${b.key}`}>{ICONS[b.key]}</span>
          <span>
            <span className="badge-title">{b.title}</span>
            <span className="badge-text">
              {b.earnedAt
                ? b.key === "section" && b.count > 1
                  ? pl.badges.sectionCount(b.count)
                  : pl.badges.earnedOn(formatDate(b.earnedAt))
                : b.comingSoon
                  ? `${b.text} · ${pl.badges.soon}`
                  : b.text}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
