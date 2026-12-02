import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorBox } from "./components/ErrorBox";
import { TopBar } from "./components/TopBar";
import { pl } from "./i18n/pl";
import { Toasts, type Toast } from "./components/Toasts";
import { UpdateBanner } from "./components/UpdateBanner";
import { getPack, importPack, listPacks, loadStudyState, onOpenFiles, socialNote, socialSyncQuiet, takePendingOpens } from "./lib/api";
import { badgeTitle } from "./lib/badges";
import { describeError, type ErrorView } from "./lib/errors";
import type { ExamResult, LoadedPack, PackSummary, RecordResult, StudyState } from "./lib/types";
import { Exam } from "./screens/Exam";
import { Library, type ImportState } from "./screens/Library";
import { Notes } from "./screens/Notes";
import { PackView, type StudyMode } from "./screens/PackView";
import { StatsScreen } from "./screens/StatsScreen";
import { FriendsScreen } from "./screens/FriendsScreen";
import { DraftEditor } from "./editor/DraftEditor";
import { EditorHome } from "./editor/EditorHome";
import { Study } from "./screens/Study";
import "./App.css";

export type Route =
  | { name: "library" }
  | { name: "stats" }
  | { name: "editor" }
  | { name: "friends" }
  | { name: "draft"; key: string }
  | { name: "pack"; packId: string }
  | { name: "notes"; packId: string; sectionId: string }
  | { name: "exam"; packId: string; session: number }
  | { name: "study"; packId: string; mode: StudyMode; sectionId?: string; itemIds?: string[]; session: number };

const IDLE_IMPORT: ImportState = { busy: false, error: null, lastImported: null };

function App() {
  const [route, setRoute] = useState<Route>({ name: "library" });
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [loadError, setLoadError] = useState<ErrorView | null>(null);
  const [study, setStudy] = useState<StudyState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [importState, setImportState] = useState<ImportState>(IDLE_IMPORT);
  const [dragging, setDragging] = useState(false);
  const [loaded, setLoaded] = useState<LoadedPack | null>(null);
  const [packError, setPackError] = useState<ErrorView | null>(null);

  const packId = "packId" in route ? route.packId : null;

  // Load the pack whenever a screen needs one; re-read after an import replaced it.
  useEffect(() => {
    if (!packId) return;
    let cancelled = false;
    setPackError(null);
    getPack(packId)
      .then((p) => !cancelled && setLoaded(p))
      .catch((e) => !cancelled && setPackError(describeError(e)));
    return () => {
      cancelled = true;
    };
  }, [packId, packs]);

  const refreshPacks = useCallback(async () => {
    try {
      setPacks(await listPacks());
      setLoadError(null);
    } catch (e) {
      setPacks([]);
      setLoadError(describeError(e));
    }
  }, []);

  // Friends: sync at start and every 15 minutes (no-op when signed out; sends only if sharing is on).
  useEffect(() => {
    void socialSyncQuiet("timer");
    const t = window.setInterval(() => void socialSyncQuiet("timer"), 15 * 60 * 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    void refreshPacks();
    loadStudyState()
      .then(setStudy)
      .catch((e) => console.error("load_study_state failed", e));
  }, [refreshPacks]);

  const importFiles = useCallback(
    async (paths: string[]) => {
      setRoute({ name: "library" });
      for (const path of paths) {
        const name = path.split(/[\\/]/).pop() ?? path;
        if (!name.toLowerCase().endsWith(".gnpack")) {
          setImportState({ busy: false, error: { message: pl.importErrors.notGnpack(name), details: [] }, lastImported: null });
          continue;
        }
        setImportState({ busy: true, error: null, lastImported: null });
        try {
          const summary = await importPack(path);
          setLoaded(null);
          setImportState({ busy: false, error: null, lastImported: summary.title });
        } catch (e) {
          setImportState({ busy: false, error: describeError(e), lastImported: null });
        }
      }
      await refreshPacks();
    },
    [refreshPacks],
  );

  // Keep the latest handler for the drag & drop listener registered once.
  const importRef = useRef(importFiles);
  importRef.current = importFiles;

  // Files double-clicked in Finder / Explorer: queued in Rust, imported here.
  useEffect(() => {
    const importPending = () =>
      takePendingOpens()
        .then((paths) => {
          if (paths.length) return importRef.current(paths);
        })
        .catch((e) => console.error("take_pending_opens failed", e));
    void importPending();
    let stop: (() => void) | undefined;
    let disposed = false;
    onOpenFiles(() => void importPending())
      .then((fn) => (disposed ? fn() : (stop = fn)))
      .catch(() => {});
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === "enter" || p.type === "over") setDragging(true);
        else if (p.type === "leave") setDragging(false);
        else if (p.type === "drop") {
          setDragging(false);
          if (p.paths.length) void importRef.current(p.paths);
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((e) => console.error("drag & drop listener failed", e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  async function onImportClick() {
    const selected = await open({
      title: pl.library.dialogTitle,
      multiple: true,
      directory: false,
      filters: [{ name: pl.library.dialogFilter, extensions: ["gnpack"] }],
    });
    if (selected) await importFiles(Array.isArray(selected) ? selected : [selected]);
  }

  /** Called by study screens after each saved answer so boxes, XP and badges stay current. */
  const onRecorded = useCallback((packId: string, itemId: string, r: RecordResult) => {
    setStudy((prev) =>
      prev
        ? {
            items: { ...prev.items, [packId]: { ...prev.items[packId], [itemId]: r.item } },
            stats: r.stats,
            badges: [...prev.badges, ...r.newBadges],
          }
        : prev,
    );
    const fresh: Toast[] = [];
    if (r.levelUp) {
      fresh.push({ id: `level-${r.stats.level.level}`, kind: "level", text: pl.toast.levelUp(r.stats.level.level) });
      void socialNote(pl.friends.notes.level(r.stats.level.level));
    }
    for (const b of r.newBadges) {
      fresh.push({ id: `badge-${b.id}`, kind: "badge", text: pl.toast.badge(badgeTitle(b.id)) });
      void socialNote(pl.friends.notes.badge(badgeTitle(b.id)));
    }
    if (fresh.length) setToasts((prev) => [...prev, ...fresh]);
  }, []);

  const onExamFinished = useCallback((packId: string, r: ExamResult) => {
    setStudy((prev) =>
      prev
        ? {
            items: { ...prev.items, [packId]: { ...prev.items[packId], ...r.items } },
            stats: r.stats,
            badges: [...prev.badges, ...r.newBadges],
          }
        : prev,
    );
    const fresh: Toast[] = [];
    if (r.levelUp) {
      fresh.push({ id: `level-${r.stats.level.level}`, kind: "level", text: pl.toast.levelUp(r.stats.level.level) });
      void socialNote(pl.friends.notes.level(r.stats.level.level));
    }
    for (const b of r.newBadges) {
      fresh.push({ id: `badge-${b.id}`, kind: "badge", text: pl.toast.badge(badgeTitle(b.id)) });
      void socialNote(pl.friends.notes.badge(badgeTitle(b.id)));
    }
    if (fresh.length) setToasts((prev) => [...prev, ...fresh]);
  }, []);

  const progress = study?.items ?? {};
  const today = study?.stats.today ?? new Date().toISOString().slice(0, 10);
  const startStudy = (packId: string, mode: StudyMode, sectionId?: string) =>
    setRoute({ name: "study", packId, mode, sectionId, session: Date.now() });

  let screen;
  switch (route.name) {
    case "library":
      screen = (
        <Library
          packs={packs}
          loadError={loadError}
          progress={progress}
          stats={study?.stats ?? null}
          badges={study?.badges ?? []}
          today={today}
          importState={importState}
          onImportClick={() => void onImportClick()}
          onDismissError={() => setImportState(IDLE_IMPORT)}
          onOpenPack={(packId) => setRoute({ name: "pack", packId })}
          onReview={(packId) => startStudy(packId, "review")}
          onCatalogInstalled={() => void refreshPacks()}
          onGoToLogin={() => setRoute({ name: "friends" })}
        />
      );
      break;
    case "stats":
      screen = (
        <StatsScreen
          packs={packs ?? []}
          study={study}
          onRestored={() =>
            loadStudyState()
              .then(setStudy)
              .catch((e) => console.error("load_study_state failed", e))
          }
        />
      );
      break;
    case "friends":
      screen = <FriendsScreen packs={packs ?? []} progress={progress} />;
      break;
    case "editor":
      screen = <EditorHome packs={packs ?? []} onOpen={(key) => setRoute({ name: "draft", key })} />;
      break;
    case "draft":
      screen = <DraftEditor key={route.key} draftKey={route.key} onLibraryChanged={() => void refreshPacks()} />;
      break;
    default: {
      const current = loaded && loaded.pack.meta.id === route.packId ? loaded : null;
      if (packError) {
        screen = (
          <main className="screen">
            <ErrorBox title={pl.pack.loadFailed} error={packError} />
          </main>
        );
      } else if (!current) {
        screen = <p className="loading">{pl.common.loading}</p>;
      } else if (route.name === "pack") {
        screen = (
          <PackView
            loaded={current}
            progress={progress}
            today={today}
            onNotes={(sectionId) => setRoute({ name: "notes", packId: route.packId, sectionId })}
            onStudy={(mode, sectionId) => startStudy(route.packId, mode, sectionId)}
            onExam={() => setRoute({ name: "exam", packId: route.packId, session: Date.now() })}
            onDeleted={(forgotProgress) => {
              const title = current.pack.meta.title;
              setLoaded(null);
              setRoute({ name: "library" });
              void refreshPacks();
              if (forgotProgress) loadStudyState().then(setStudy).catch((e) => console.error("load_study_state failed", e));
              setToasts((prev) => [...prev, { id: `deleted-${Date.now()}`, kind: "info", text: pl.pack.delete.done(title) }]);
            }}
          />
        );
      } else if (route.name === "exam") {
        screen = (
          <Exam
            key={route.session}
            loaded={current}
            onFinished={onExamFinished}
            onRetryWrong={(itemIds) => setRoute({ name: "study", packId: route.packId, mode: "quiz", itemIds, session: Date.now() })}
            onAgain={() => setRoute({ name: "exam", packId: route.packId, session: Date.now() })}
            onBack={() => setRoute({ name: "pack", packId: route.packId })}
          />
        );
      } else if (route.name === "notes") {
        screen = (
          <Notes
            key={route.sectionId}
            loaded={current}
            sectionId={route.sectionId}
            onOpenSection={(sectionId) => setRoute({ name: "notes", packId: route.packId, sectionId })}
            onStudy={(mode, sectionId) => startStudy(route.packId, mode, sectionId)}
          />
        );
      } else {
        screen = (
          <Study
            key={route.session}
            loaded={current}
            mode={route.mode}
            sectionId={route.sectionId}
            itemIds={route.itemIds}
            progress={progress[route.packId]}
            today={today}
            onRecorded={onRecorded}
            onRestart={(itemIds) => setRoute({ ...route, itemIds, session: Date.now() })}
            onBack={() => setRoute({ name: "pack", packId: route.packId })}
          />
        );
      }
    }
  }

  const backTarget: Route | null =
    route.name === "library" || route.name === "stats" || route.name === "editor" || route.name === "friends"
      ? null
      : route.name === "draft"
        ? { name: "editor" }
        : route.name === "pack"
          ? { name: "library" }
          : { name: "pack", packId: route.packId };

  return (
    <div className="app">
      {/* Study screens have their own header (close button + progress), as in the mockups. */}
      {route.name !== "study" && route.name !== "exam" && (
        <TopBar
          stats={study?.stats ?? null}
          nav={
            backTarget
              ? undefined
              : route.name === "stats" || route.name === "editor" || route.name === "friends"
                ? route.name
                : "library"
          }
          onNavigate={(to) => setRoute({ name: to } as Route)}
          onBack={backTarget ? () => setRoute(backTarget) : undefined}
          backLabel={
            backTarget?.name === "library" ? pl.topBar.backToLibrary : backTarget?.name === "editor" ? pl.editor.backToDrafts : loaded?.pack.meta.title
          }
        />
      )}
      {screen}
      <UpdateBanner />
      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-inner">{pl.library.dropHint}</div>
        </div>
      )}
    </div>
  );
}

export default App;
