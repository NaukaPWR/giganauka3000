import { pl } from "../i18n/pl";

export function Library() {
  return (
    <main className="screen">
      <h1 className="screen-title">{pl.library.title}</h1>
      <div className="empty-state">
        <p>{pl.library.empty}</p>
      </div>
    </main>
  );
}
