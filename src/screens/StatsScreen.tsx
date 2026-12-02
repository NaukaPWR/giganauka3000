import { useEffect, useState } from "react";
import { BadgeGrid } from "../components/BadgeGrid";
import { BackupPanel } from "./BackupPanel";
import { FlameIcon } from "../components/Icons";
import { pl } from "../i18n/pl";
import { getActivity, listExams } from "../lib/api";
import { relativeDay } from "../lib/exam";
import { boxCounts, dueSummary, mastery } from "../lib/progress";
import type { DayActivity, ExamRecord, PackSummary, StudyState } from "../lib/types";

interface Props {
  packs: PackSummary[];
  study: StudyState | null;
  /** A backup replaced the progress: reload it. */
  onRestored: () => void;
}

const DAYS = 30;

function shortDate(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
}

export function StatsScreen({ packs, study, onRestored }: Props) {
  const [activity, setActivity] = useState<DayActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [exams, setExams] = useState<ExamRecord[]>([]);
  const answersKey = study?.stats.xp ?? 0;

  useEffect(() => {
    getActivity(DAYS)
      .then(setActivity)
      .catch((e) => {
        console.error("get_activity failed", e);
        setFailed(true);
      });
    listExams(null, 10)
      .then(setExams)
      .catch((e) => console.error("list_exams failed", e));
  }, [answersKey]);

  if (!study) return <p className="loading">{pl.common.loading}</p>;
  const { stats } = study;
  const levelPct = Math.round((stats.level.into / stats.level.size) * 100);
  const goalPct = Math.min(100, Math.round((stats.todayMinutes / stats.goalMinutes) * 100));
  const maxMinutes = Math.max(1, ...(activity ?? []).map((d) => d.minutes));
  const sumMinutes = (activity ?? []).reduce((n, d) => n + d.minutes, 0);
  const sumAnswers = (activity ?? []).reduce((n, d) => n + d.answers, 0);

  return (
    <main className="screen screen-wide">
      <h1 className="display-xl">{pl.stats.title}</h1>

      <section className="stat-cards">
        <div className="stat-card">
          <div className="stat-card-head">
            <span className="level-badge">{stats.level.level}</span>
            <span className="stat-card-title">{pl.stats.level(stats.level.level)}</span>
          </div>
          <div className="track">
            <div className="track-fill" style={{ width: `${levelPct}%` }} />
          </div>
          <p className="muted">{pl.stats.xpToNext(stats.level.into, stats.level.size)}</p>
          <p className="muted">{pl.stats.totalXp(stats.xp)}</p>
        </div>
        <div className="stat-card">
          <div className="stat-card-head">
            <FlameIcon size={28} />
            <span className="stat-card-title">{pl.stats.streak}</span>
          </div>
          <p className="stat-big">{pl.stats.streakValue(stats.streak)}</p>
          <p className="muted">{pl.topBar.streakHint}</p>
        </div>
        <div className="stat-card">
          <div className="stat-card-head">
            <span className="stat-card-title">{pl.stats.today}</span>
          </div>
          <p className="stat-big">{pl.stats.todayValue(stats.todayMinutes, stats.goalMinutes)}</p>
          <div className="track track-xp">
            <div className="track-fill" style={{ width: `${goalPct}%` }} />
          </div>
          <p className="muted">
            {pl.stats.todayAnswers(stats.todayAnswers)} · {pl.study.xpGained(stats.todayXp)}
          </p>
        </div>
      </section>

      <section className="block">
        <div className="block-head">
          <h2 className="display-lg">{pl.stats.activityTitle}</h2>
          <div className="topbar-spacer" />
          {activity && <span className="muted">{pl.stats.activitySum(sumMinutes, sumAnswers)}</span>}
        </div>
        {failed && <p className="muted">{pl.stats.loadFailed}</p>}
        {activity && (
          <div className="activity-card">
            <div className="activity-chart" role="img" aria-label={pl.stats.activityHint}>
              {activity.map((d) => (
                <div
                  key={d.day}
                  className={d.day === stats.today ? "activity-col today" : "activity-col"}
                  title={pl.stats.activityDay(shortDate(d.day), d.minutes, d.answers, d.xp)}
                >
                  <div
                    className={d.answers ? "activity-bar" : "activity-bar empty"}
                    style={{ height: `${d.answers ? Math.max(6, (d.minutes / maxMinutes) * 100) : 3}%` }}
                  />
                </div>
              ))}
            </div>
            <div className="activity-axis">
              <span>{shortDate(activity[0].day)}</span>
              <span className="muted">{pl.stats.activityHint}</span>
              <span>{shortDate(activity[activity.length - 1].day)}</span>
            </div>
          </div>
        )}
      </section>

      <section className="block">
        <h2 className="display-lg">{pl.stats.packsTitle}</h2>
        {packs.length === 0 || Object.keys(study.items).length === 0 ? (
          <p className="muted">{pl.stats.empty}</p>
        ) : (
          <ul className="unit-grid">
            {packs.map((p) => {
              const prog = study.items[p.id];
              const m = mastery(p.items, prog);
              const { boxes, fresh } = boxCounts(p.items, prog);
              const total = Math.max(1, fresh + boxes.reduce((a, b) => a + b, 0));
              const states = Object.values(prog ?? {});
              const attempts = states.reduce((n, s) => n + s.attempts, 0);
              const good = states.reduce((n, s) => n + s.good, 0);
              const due = dueSummary(p.items, prog, stats.today).due;
              return (
                <li key={p.id} className="unit-card">
                  <div className="unit-head">
                    <h3 className="unit-title">{p.title}</h3>
                    <span className="tag tag-neutral">{Math.round(m.ratio * 100)}%</span>
                  </div>
                  <div className="box-bar" title={pl.stats.boxesLegend}>
                    {fresh > 0 && <span className="box-seg box-fresh" style={{ width: `${(fresh / total) * 100}%` }} title={`${pl.stats.fresh}: ${fresh}`} />}
                    {boxes.map((n, i) =>
                      n > 0 ? (
                        <span key={i} className={`box-seg box-${i + 1}`} style={{ width: `${(n / total) * 100}%` }} title={`${pl.stats.box(i + 1)}: ${n}`} />
                      ) : null,
                    )}
                  </div>
                  <span className="unit-meta">
                    {[attempts ? pl.stats.accuracy(Math.round((good / attempts) * 100)) : null, pl.stats.due(due)].filter(Boolean).join(" · ")}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="block">
        <h2 className="display-lg">{pl.exam.historyTitle}</h2>
        {exams.length === 0 ? (
          <p className="muted">{pl.exam.historyEmpty}</p>
        ) : (
          <ul className="exam-history">
            {exams.map((e) => (
              <li key={e.id} className="exam-history-row">
                <span className={e.passed ? "exam-history-grade passed" : "exam-history-grade"}>{e.grade}</span>
                <span className="exam-history-pack">{packs.find((p) => p.id === e.packId)?.title ?? e.packId}</span>
                <span className="muted">{e.percent}%</span>
                <span className="muted">{relativeDay(e.finishedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="block">
        <h2 className="display-lg">{pl.library.badgesTitle}</h2>
        <BadgeGrid badges={study.badges} />
      </section>

      <BackupPanel onRestored={onRestored} />
    </main>
  );
}
