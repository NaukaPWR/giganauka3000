import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { ErrorBox } from "./components/ErrorBox";
import { TopBar } from "./components/TopBar";
import { pl } from "./i18n/pl";
import { getPack, importPack, listPacks, loadProgress } from "./lib/api";
import { describeError, type ErrorView } from "./lib/errors";
import type { ItemProgress, LoadedPack, PackSummary, Progress } from "./lib/types";
import { Library, type ImportState } from "./screens/Library";
import { Notes } from "./screens/Notes";
import { PackView, type StudyMode } from "./screens/PackView";
import { Study } from "./screens/Study";
import "./App.css";

export type Route =
  | { name: "library" }
  | { name: "pack"; packId: string }
  | { name: "notes"; packId: string; sectionId: string }
  | { name: "study"; packId: string; mode: StudyMode; sectionId?: string; itemIds?: string[]; session: number };

const IDLE_IMPORT: ImportState = { busy: false, error: null, lastImported: null };

function App() {
  const [route, setRoute] = useState<Route>({ name: "library" });
  const [packs, setPacks] = useState<PackSummary[] | null>(null);
  const [loadError, setLoadError] = useState<ErrorView | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  const [importState, setImportState] = useState<ImportState>(IDLE_IMPORT);
  const [dragging, setDragging] = useState(false);
  const [loaded, setLoaded] = useState<LoadedPack | null>(null);
  const [packError, setPackError] = useState<ErrorView | null>(null);

  const packId = route.name === "library" ? null : route.packId;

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

  useEffect(() => {
    void refreshPacks();
    loadProgress()
      .then(setProgress)
      .catch((e) => console.error("load_progress failed", e));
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

  /** Called by study screens after each saved answer so progress bars stay current. */
  const onProgress = useCallback((packId: string, itemId: string, p: ItemProgress) => {
    setProgress((prev) => ({ ...prev, [packId]: { ...prev[packId], [itemId]: p } }));
  }, []);

  let screen;
  switch (route.name) {
    case "library":
      screen = (
        <Library
          packs={packs}
          loadError={loadError}
          progress={progress}
          importState={importState}
          onImportClick={() => void onImportClick()}
          onDismissError={() => setImportState(IDLE_IMPORT)}
          onOpenPack={(packId) => setRoute({ name: "pack", packId })}
        />
      );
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
            onNotes={(sectionId) => setRoute({ name: "notes", packId: route.packId, sectionId })}
            onStudy={(mode, sectionId) => setRoute({ name: "study", packId: route.packId, mode, sectionId, session: Date.now() })}
          />
        );
      } else if (route.name === "notes") {
        screen = (
          <Notes
            key={route.sectionId}
            loaded={current}
            sectionId={route.sectionId}
            onOpenSection={(sectionId) => setRoute({ name: "notes", packId: route.packId, sectionId })}
            onStudy={(mode, sectionId) => setRoute({ name: "study", packId: route.packId, mode, sectionId, session: Date.now() })}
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
            onRecorded={onProgress}
            onRestart={(itemIds) => setRoute({ ...route, itemIds, session: Date.now() })}
            onBack={() => setRoute({ name: "pack", packId: route.packId })}
          />
        );
      }
    }
  }

  const backTarget: Route | null =
    route.name === "library" ? null : route.name === "pack" ? { name: "library" } : { name: "pack", packId: route.packId };

  return (
    <div className="app">
      {/* Study screens have their own header (close button + progress), as in the mockups. */}
      {route.name !== "study" && (
        <TopBar
          onBack={backTarget ? () => setRoute(backTarget) : undefined}
          backLabel={backTarget?.name === "library" ? pl.topBar.backToLibrary : loaded?.pack.meta.title}
        />
      )}
      {screen}
      {dragging && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-inner">{pl.library.dropHint}</div>
        </div>
      )}
    </div>
  );
}

export default App;
