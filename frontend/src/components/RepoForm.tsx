import { useCallback, useEffect, useState } from "react";
import { getSupported, githubLoginUrl, githubLogout } from "../api/client";
import type { GitHubSession } from "../api/client";
import { getPlatformLabel } from "../constants";

interface RepoFormProps {
  onSubmit: (
    repoUrl: string,
    ciPlatform: string,
    branch?: string,
    privateRepository?: boolean,
  ) => void;
  onLogout: () => void;
  github: GitHubSession | null;
  isLoading: boolean;
  onPlatformChange?: (platform: string) => void;
}

const fieldClassName =
  "w-full rounded-lg border border-line bg-abyss/70 px-3 py-2 text-sm text-star placeholder:text-faint transition focus:border-pulsar focus:outline-none focus:ring-2 focus:ring-pulsar/25";

const githubLoginErrors: Record<string, string> = {
  GITHUB_LOGIN_STATE:
    "Сессия входа истекла или потерялась. Начни вход заново на этой странице.",
  GITHUB_LOGIN_CANCELLED:
    "GitHub не выдал код входа. Запусти вход в приложении и подтверди авторизацию на GitHub.",
  GITHUB_CLIENT_CREDENTIALS:
    "GitHub отклонил Client ID или Client secret. Проверь, что оба значения взяты из одной GitHub App.",
  GITHUB_REDIRECT_URI:
    "GitHub отклонил адрес возврата. Проверь Redirect URI в настройках GitHub App.",
  GITHUB_OAUTH_CODE:
    "GitHub отклонил код входа. Начни вход заново в одной вкладке.",
  GITHUB_NETWORK:
    "Backend не смог подключиться к GitHub. Проверь доступность GitHub на этом компьютере.",
};

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

export function RepoForm({
  onSubmit,
  onLogout,
  github,
  isLoading,
  onPlatformChange,
}: RepoFormProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [ciPlatform, setCiPlatform] = useState("");
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [isLoadingPlatforms, setIsLoadingPlatforms] = useState(true);
  const [errorPlatforms, setErrorPlatforms] = useState("");
  const [privateRepository, setPrivateRepository] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [errorGitHub, setErrorGitHub] = useState(() => {
    const code = new URLSearchParams(window.location.search).get("github");
    if (!code) return "";
    return Object.hasOwn(githubLoginErrors, code)
      ? githubLoginErrors[code]
      : "Не удалось войти через GitHub. Попробуйте ещё раз.";
  });

  const loadPlatforms = useCallback(() => {
    getSupported()
      .then((data) => {
        setPlatforms(data.platforms);
        if (data.platforms.length > 0) {
          setCiPlatform((current) => current || data.platforms[0]);
        }
      })
      .catch((err) => {
        setErrorPlatforms(err.message);
      })
      .finally(() => {
        setIsLoadingPlatforms(false);
      });
  }, []);

  useEffect(() => {
    loadPlatforms();
  }, [loadPlatforms]);

  const retryPlatforms = () => {
    setIsLoadingPlatforms(true);
    setErrorPlatforms("");
    loadPlatforms();
  };

  useEffect(() => {
    if (ciPlatform) onPlatformChange?.(ciPlatform);
  }, [ciPlatform, onPlatformChange]);

  const logout = async () => {
    setLoggingOut(true);
    try {
      await githubLogout();
      setPrivateRepository(false);
      setErrorGitHub("");
      onLogout();
    } catch {
      setErrorGitHub("Не удалось выйти из GitHub");
    } finally {
      setLoggingOut(false);
    }
  };

  const loginRequired = privateRepository && !github?.login;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!repoUrl.trim() || !ciPlatform || loginRequired) return;
    onSubmit(
      repoUrl.trim(),
      ciPlatform,
      branch.trim() || undefined,
      privateRepository,
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {github?.enabled && (
        <div className="flex flex-col gap-2 rounded-lg border border-line/70 bg-raised/40 p-3">
          {github.login ? (
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-xs text-dim">
                <GitHubMark className="h-4 w-4 shrink-0 text-star" />
                <span className="truncate">{github.login}</span>
              </span>
              <button
                type="button"
                onClick={logout}
                disabled={isLoading || loggingOut}
                className="shrink-0 rounded-md border border-line bg-raised px-2 py-1 text-[11px] font-medium text-dim transition hover:border-redshift/50 hover:text-redshift disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loggingOut ? "Выход..." : "Выйти"}
              </button>
            </div>
          ) : (
            <a
              href={githubLoginUrl}
              className="flex items-center justify-center gap-2 rounded-md border border-line bg-raised px-3 py-2 text-xs font-medium text-star transition hover:border-pulsar/50 hover:text-pulsar"
            >
              <GitHubMark className="h-4 w-4" />
              Войти через GitHub
            </a>
          )}

          {(github.login || privateRepository) && (
            <label className="flex items-center gap-2 text-xs text-dim">
              <input
                type="checkbox"
                checked={privateRepository}
                onChange={(event) => setPrivateRepository(event.target.checked)}
                className="h-4 w-4 accent-pulsar"
              />
              Приватный репозиторий GitHub
            </label>
          )}

          {loginRequired && (
            <p className="text-[11px] leading-relaxed text-flare">
              Для приватного репозитория нужно войти через GitHub.
            </p>
          )}
        </div>
      )}

      {errorGitHub && (
        <p className="text-xs text-redshift" role="alert">
          {errorGitHub}
        </p>
      )}

      <div>
        <label
          htmlFor="repo-url"
          className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-dim"
        >
          Ссылка на репозиторий <span className="text-nova">*</span>
        </label>
        <input
          id="repo-url"
          type="url"
          required
          placeholder="https://github.com/owner/repo"
          value={repoUrl}
          onChange={(event) => setRepoUrl(event.target.value)}
          className={fieldClassName}
        />
        <p className="mt-1 text-[11px] text-faint">
          GitHub (публичный или приватный) или GitLab, только HTTPS
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
        <div>
          <label
            htmlFor="branch"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-dim"
          >
            Ветка (опционально)
          </label>
          <input
            id="branch"
            type="text"
            placeholder="main"
            value={branch}
            onChange={(event) => setBranch(event.target.value)}
            className={fieldClassName}
          />
        </div>
        <div>
          <label
            htmlFor="ci-platform"
            className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-dim"
          >
            CI-платформа <span className="text-nova">*</span>
          </label>
          <select
            id="ci-platform"
            required
            value={ciPlatform}
            onChange={(event) => setCiPlatform(event.target.value)}
            disabled={isLoadingPlatforms || platforms.length === 0}
            className={`${fieldClassName} appearance-none pr-8 disabled:cursor-not-allowed disabled:opacity-50`}
            style={{
              backgroundImage:
                "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2393a0d8' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\")",
              backgroundRepeat: "no-repeat",
              backgroundPosition: "right 0.7rem center",
            }}
          >
            {isLoadingPlatforms && <option value="">Загрузка...</option>}
            {!isLoadingPlatforms && platforms.length === 0 && (
              <option value="">Нет доступных платформ</option>
            )}
            {platforms.map((platform) => (
              <option key={platform} value={platform}>
                {getPlatformLabel(platform)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {errorPlatforms && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-redshift/30 bg-redshift/10 px-3 py-2">
          <p className="text-xs text-redshift">
            Ошибка загрузки платформ: {errorPlatforms}
          </p>
          <button
            type="button"
            onClick={retryPlatforms}
            className="shrink-0 rounded-md border border-redshift/40 px-2 py-1 text-xs font-medium text-redshift transition hover:bg-redshift/20"
          >
            Повторить
          </button>
        </div>
      )}

      <button
        type="submit"
        disabled={
          isLoading ||
          isLoadingPlatforms ||
          loggingOut ||
          loginRequired ||
          platforms.length === 0
        }
        className="mt-1 w-full rounded-lg bg-linear-to-r from-pulsar to-quasar px-4 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(91,140,255,0.35)] transition hover:brightness-110 hover:shadow-[0_0_36px_rgba(139,92,246,0.5)] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
      >
        {isLoading ? (
          <span className="flex items-center justify-center gap-2">
            <svg
              className="h-4 w-4 animate-spin"
              viewBox="0 0 24 24"
              fill="none"
            >
              <circle
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeOpacity="0.25"
                strokeWidth="3"
              />
              <path
                d="M22 12a10 10 0 0 0-10-10"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              />
            </svg>
            Генерация...
          </span>
        ) : (
          "Сгенерировать пайплайн"
        )}
      </button>
    </form>
  );
}
