import { FlameIcon } from "../components/Icons";
import { pl } from "../i18n/pl";
import { feed, sharedPacks, streaks, weekStart, weeklyRanking } from "../lib/friends";
import { mastery } from "../lib/progress";
import type { FriendsData, PackSummary, Progress } from "../lib/types";

const t = pl.friends;

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Ranking, streaks, shared packs and the feed (SPEC §5a). */
export function FriendsBoard({ data, packs, progress, onRefresh }: {
  data: FriendsData;
  packs: PackSummary[];
  progress: Progress;
  onRefresh: () => void;
}) {
  const me = data.me;
  const friends = data.friends;
  const ranking = weeklyRanking(friends, me, weekStart());
  const iAmShared = friends.some((f) => f.login === me);
  const mine = Object.fromEntries(packs.filter((p) => progress[p.id]).map((p) => [p.id, mastery(p.items, progress[p.id]).ratio]));
  const shared = sharedPacks(friends, me, mine, t.you);
  const items = feed(friends, me);
  const title = (id: string) => packs.find((p) => p.id === id)?.title ?? id;
  const top = Math.max(1, ...ranking.map((r) => r.xp));

  return (
    <>
      {data.offline && (
        <div className="notice notice-warn friends-stale">
          {t.stale(data.fetchedAt ? new Date(data.fetchedAt).toLocaleString("pl-PL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) : "—")}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh}>
            {t.refresh}
          </button>
        </div>
      )}

      {friends.length === 0 ? (
        <p className="empty-card">{t.noFriends}</p>
      ) : (
        <div className="friends-grid">
          <section className="card-panel">
            <h2 className="display-md">{t.rankingTitle}</h2>
            <p className="field-hint">{t.rankingHint}</p>
            <ol className="ranking">
              {ranking.map((r, i) => (
                <li key={r.login} className={r.me ? "rank-row me" : "rank-row"}>
                  <span className="rank-pos">{i + 1}</span>
                  <span className="rank-name">{r.me ? t.you : r.name}</span>
                  <span className="rank-bar track track-xp" aria-hidden="true">
                    <span className="track-fill" style={{ width: `${(r.xp / top) * 100}%` }} />
                  </span>
                  <span className="rank-xp">{t.xpWeek(r.xp)}</span>
                  <span className="muted rank-level">{t.levelShort(r.level)}</span>
                </li>
              ))}
            </ol>
            {!iAmShared && <p className="field-hint">{t.notInRanking}</p>}
          </section>

          <section className="card-panel">
            <h2 className="display-md">{t.streaksTitle}</h2>
            <ul className="streak-list">
              {streaks(friends, me).map((s) => (
                <li key={s.login} className={s.me ? "streak-row me" : "streak-row"}>
                  <span className="rank-name">{s.me ? t.you : s.name}</span>
                  {s.streak > 0 ? (
                    <span className="streak-pill">
                      <FlameIcon size={16} />
                      {t.streakDays(s.streak)}
                    </span>
                  ) : (
                    <span />
                  )}
                  <span className="muted">{t.bestStreak(s.best)}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="card-panel">
            <h2 className="display-md">{t.sharedTitle}</h2>
            <p className="field-hint">{t.sharedHint}</p>
            {shared.length === 0 ? (
              <p className="muted">{t.sharedNone}</p>
            ) : (
              shared.map((sp) => (
                <div key={sp.packId} className="shared-pack">
                  <h3 className="unit-title">{title(sp.packId)}</h3>
                  {sp.people.map((p) => (
                    <div key={p.login || "me"} className={p.me ? "shared-row me" : "shared-row"}>
                      <span className="rank-name">{p.name}</span>
                      <span className="track" aria-hidden="true">
                        <span className="track-fill" style={{ width: `${Math.round(p.mastered * 100)}%` }} />
                      </span>
                      <span className="pct">{Math.round(p.mastered * 100)}%</span>
                    </div>
                  ))}
                </div>
              ))
            )}
          </section>

          <section className="card-panel">
            <h2 className="display-md">{t.feedTitle}</h2>
            {items.length === 0 ? (
              <p className="muted">{t.feedNone}</p>
            ) : (
              <ul className="feed">
                {items.map((e, i) => (
                  <li key={i} className="feed-row">
                    <span>
                      <strong>{e.me ? t.you : e.name}</strong>: {e.text}
                    </span>
                    <span className="muted feed-when">{when(e.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </>
  );
}
