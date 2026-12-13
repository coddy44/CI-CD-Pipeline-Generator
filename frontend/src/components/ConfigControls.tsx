import type { PipelineEdits } from "../lib/pipelineEdits";
import { countEdits } from "../lib/pipelineEdits";
import { getPlatformLabel } from "../constants";

interface ConfigControlsProps {
  language: string;
  platform: string;
  baseVersion: string;
  baseBranch: string;
  edits: PipelineEdits;
  onVersion: (value: string | null) => void;
  onBranch: (value: string | null) => void;
  onResetAll: () => void;
}

const VERSION_OPTIONS: Record<string, string[]> = {
  JAVA: ["11", "17", "21", "25"],
  TYPESCRIPT: ["18", "20", "22", "24"],
  JAVASCRIPT: ["18", "20", "22", "24"],
  PYTHON: ["3.10", "3.11", "3.12", "3.13"],
};

const SECRET_HINTS: Record<string, string> = {
  GITLAB_CI:
    "Секреты — в Settings → CI/CD → Variables. В файле оставляй только $VARIABLE.",
  JENKINS:
    "Секреты — через credentials() / withCredentials. Не вписывай значения в Jenkinsfile.",
  GITHUB_ACTIONS:
    "Секреты — в Settings → Secrets and variables. В файле используй ${{ secrets.NAME }}.",
};

const fieldClassName =
  "w-full rounded-lg border border-line bg-abyss/70 px-3 py-2 text-sm text-star transition focus:border-pulsar focus:outline-none focus:ring-2 focus:ring-pulsar/25";

export function ConfigControls({
  language,
  platform,
  baseVersion,
  baseBranch,
  edits,
  onVersion,
  onBranch,
  onResetAll,
}: ConfigControlsProps) {
  const options = VERSION_OPTIONS[language] ?? [baseVersion];
  const version = edits.version ?? baseVersion;
  const branch = edits.branch ?? baseBranch;
  const total = countEdits(edits);

  return (
    <div className="anim-fade-up flex flex-col gap-3 rounded-lg border border-line/70 bg-raised/40 p-4">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">
          Тонкая настройка
        </p>
        <span className="rounded-full border border-flare/30 bg-flare/10 px-2 py-0.5 text-[10px] font-medium text-flare">
          правок: {total}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-dim">
            Версия рантайма
          </span>
          <select
            value={version}
            onChange={(event) =>
              onVersion(
                event.target.value === baseVersion ? null : event.target.value,
              )
            }
            className={`${fieldClassName} appearance-none`}
          >
            {[...new Set([baseVersion, ...options])].map((option) => (
              <option key={option} value={option}>
                {option}
                {option === baseVersion ? " (исходная)" : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-dim">
            Ветка в правилах запуска
          </span>
          <input
            type="text"
            value={branch}
            onChange={(event) =>
              onBranch(
                event.target.value === baseBranch ? null : event.target.value,
              )
            }
            className={fieldClassName}
          />
        </label>
      </div>

      <p className="rounded-md border border-comet/25 bg-comet/10 p-2.5 text-[11px] leading-relaxed text-comet">
        {SECRET_HINTS[platform] ?? SECRET_HINTS.GITHUB_ACTIONS}
      </p>

      <button
        type="button"
        onClick={onResetAll}
        disabled={total === 0}
        className="w-full rounded-lg border border-line bg-raised px-3 py-2 text-xs font-medium text-dim transition hover:border-redshift/50 hover:text-redshift disabled:cursor-not-allowed disabled:opacity-40"
      >
        Сбросить все правки · {getPlatformLabel(platform)}
      </button>
    </div>
  );
}
