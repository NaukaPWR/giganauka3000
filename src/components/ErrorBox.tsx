import { pl } from "../i18n/pl";
import type { ErrorView } from "../lib/errors";

interface Props {
  title: string;
  error: ErrorView;
  onClose?: () => void;
}

export function ErrorBox({ title, error, onClose }: Props) {
  return (
    <div className="error-box" role="alert">
      <div className="error-box-head">
        <strong>{title}</strong>
        {onClose && (
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>
            {pl.common.close}
          </button>
        )}
      </div>
      <p>{error.message}</p>
      {error.details.length > 0 && (
        <ul>
          {error.details.map((d, i) => (
            <li key={i}>
              <code>{d}</code>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
