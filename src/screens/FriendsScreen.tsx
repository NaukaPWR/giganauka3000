import { openUrl } from "@tauri-apps/plugin-opener";
import { useEffect, useState } from "react";
import { pl } from "../i18n/pl";
import { authCancel, authLogout, authStart, authWait, socialFriends, socialStatus, socialSyncQuiet } from "../lib/api";
import type { AuthError, DeviceCode, FriendsData, PackSummary, Progress, SocialStatus } from "../lib/types";
import { FriendsBoard } from "./FriendsBoard";
import { SharingPanel } from "./SharingPanel";

const t = pl.friends;

function errorText(e: unknown): string {
  const code = (e as AuthError | undefined)?.code;
  return (code && t.errors[code]) || t.errors.gitHub;
}

type Phase = { kind: "loading" } | { kind: "idle" } | { kind: "starting" } | { kind: "code"; code: DeviceCode } | { kind: "ready" };

/** Friends (SPEC §5a): GitHub sign-in, the group's ranking and feed, and the own sharing settings. */
export function FriendsScreen({ packs, progress }: { packs: PackSummary[]; progress: Progress }) {
  const [status, setStatus] = useState<SocialStatus | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [data, setData] = useState<FriendsData | null>(null);

  // Cached friends at once, then a fresh sync when signed in.
  useEffect(() => {
    if (phase.kind !== "ready") return;
    let cancelled = false;
    socialFriends()
      .then((d) => !cancelled && setData(d))
      .catch(() => {});
    socialSyncQuiet("open").then((d) => d && !cancelled && setData(d));
    return () => {
      cancelled = true;
    };
  }, [phase.kind]);

  const refresh = () =>
    socialStatus()
      .then((s) => {
        setStatus(s);
        setPhase(s.loggedIn ? { kind: "ready" } : { kind: "idle" });
      })
      .catch((e) => {
        setError(errorText(e));
        setPhase({ kind: "idle" });
      });

  useEffect(() => {
    void refresh();
    // Leaving the screen stops a pending login.
    return () => void authCancel().catch(() => {});
  }, []);

  async function login() {
    setError(null);
    setPhase({ kind: "starting" });
    try {
      const code = await authStart();
      setPhase({ kind: "code", code });
      const s = await authWait();
      setStatus(s);
      setPhase({ kind: "ready" });
    } catch (e) {
      if ((e as AuthError)?.code !== "cancelled") setError(errorText(e));
      setPhase({ kind: "idle" });
    }
  }

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the code is visible anyway */
    }
  }

  async function logout() {
    await authLogout().catch((e) => setError(errorText(e)));
    await refresh();
  }

  const group = status?.group ?? "NaukaPWR/giganauka-postepy";

  return (
    <main className="screen screen-narrow">
      <section className="hero friends-hero">
        <div className="hero-main">
          <h1 className="display-xl">{t.title}</h1>
          <p className="hero-lead">{t.intro}</p>
        </div>
      </section>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {phase.kind === "loading" && <p className="loading">{pl.common.loading}</p>}

      {(phase.kind === "idle" || phase.kind === "starting") && (
        <section className="card-panel">
          <p className="muted">{t.privacy}</p>
          <div className="btn-row">
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void login()} disabled={phase.kind === "starting"}>
              {phase.kind === "starting" ? t.starting : t.login}
            </button>
          </div>
        </section>
      )}

      {phase.kind === "code" && (
        <section className="card-panel device-code">
          <p className="field-label">{t.codeTitle}</p>
          <p className="device-code-value" aria-live="polite">
            {phase.code.userCode}
          </p>
          <p className="muted">{t.codeSteps}</p>
          <div className="btn-row btn-row-center">
            <button type="button" className="btn btn-outline" onClick={() => void copy(phase.code.userCode)}>
              {copied ? t.copied : t.copy}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void openUrl(phase.code.verificationUri)}>
              {t.openGitHub}
            </button>
          </div>
          <p className="hint hint-center">{t.waiting}</p>
          <div className="btn-row btn-row-center">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void authCancel()}>
              {t.cancel}
            </button>
          </div>
        </section>
      )}

      {phase.kind === "ready" && status && (
        <section className="card-panel">
          {status.user && <p className="friends-user">{t.loggedInAs(status.user.name ?? "", status.user.login)}</p>}
          {status.offline ? (
            <p className="notice notice-warn">{t.offline}</p>
          ) : status.access === "write" ? (
            <p className="notice">{t.accessWrite(group)}</p>
          ) : status.access === "read" ? (
            <p className="notice notice-warn">{t.accessRead(group)}</p>
          ) : (
            <p className="notice notice-warn">{t.accessNone(group)}</p>
          )}
          <div className="btn-row">
            {status.offline && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void refresh()}>
                {t.retry}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void logout()}>
              {t.logout}
            </button>
          </div>
          <p className="field-hint">{t.logoutHint}</p>
        </section>
      )}

      {phase.kind === "ready" && status?.loggedIn && status.access !== "none" && data && (
        <FriendsBoard data={data} packs={packs} progress={progress} onRefresh={() => void socialSyncQuiet("timer").then((d) => d && setData(d))} />
      )}
      {phase.kind === "ready" && status?.loggedIn && <SharingPanel data={data} onData={setData} />}
    </main>
  );
}
