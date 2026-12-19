import { useEffect, useRef, useState } from "react";
import type { PipelineStep } from "../api/types";
import {
  getPlatformDocsUrl,
  getPlatformLabel,
  getStepGuide,
} from "../constants";
import {
  VERSION_OPTIONS,
  getActionVersion,
  getDockerTag,
  getPersistCredentials,
  getRuntimeVersionFromCommand,
  setActionVersion,
  setDockerTag,
  setPersistCredentials,
  setRuntimeVersionInCommand,
} from "../lib/pipelineEdits";
import { getStepAppearance } from "./CustomPipelineNode";

interface NodeInspectorProps {
  step: PipelineStep;
  steps: PipelineStep[];
  platform: string;
  language: string;
  baseVersion: string;
  runtimeVersion: string;
  isRuntimeOwner: boolean;
  isModified: boolean;
  commandOverride: string | null;
  onCommandChange: (id: string, value: string | null) => void;
  onRuntimeVersion: (value: string | null) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}

const chipClassName =
  "rounded-md border border-line bg-abyss/80 px-2 py-0.5 font-mono text-[11px] text-dim";

const fieldClassName =
  "w-full rounded-lg border border-line bg-abyss/70 px-2.5 py-1.5 text-xs text-star transition focus:border-pulsar focus:outline-none focus:ring-2 focus:ring-pulsar/25";

export function NodeInspector({
  step,
  steps,
  platform,
  language,
  baseVersion,
  runtimeVersion,
  isRuntimeOwner,
  isModified,
  commandOverride,
  onCommandChange,
  onRuntimeVersion,
  onSelect,
  onClose,
}: NodeInspectorProps) {
  const [isCopied, setIsCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const { accent, Icon } = getStepAppearance({
    label: step.label,
    stepId: step.id,
    actionType: step.actionType,
    onInspect: onSelect,
  });
  const guide = getStepGuide(step.id, step.actionType);
  const originalCommand = step.details?.command ?? "";
  const command = commandOverride ?? originalCommand;
  const index = steps.findIndex((item) => item.id === step.id) + 1;
  const dependents = steps.filter((item) => item.needs.includes(step.id));
  const needs = steps.filter((item) => step.needs.includes(item.id));

  const actionVersion = getActionVersion(command);
  const persistCredentials = getPersistCredentials(command);
  const dockerTag = step.id === "docker" ? getDockerTag(command) : null;
  const isGithub = platform === "GITHUB_ACTIONS";
  const runtimeValue = isGithub
    ? (getRuntimeVersionFromCommand(command) ?? baseVersion)
    : runtimeVersion;
  const versionOptions = [
    ...new Set([
      runtimeValue,
      baseVersion,
      ...(VERSION_OPTIONS[language] ?? []),
    ]),
  ];
  const hasKnobs =
    isRuntimeOwner || actionVersion !== null || dockerTag !== null;

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => setIsCopied(false), [step.id]);

  const applyCommand = (next: string) => {
    onCommandChange(step.id, next === originalCommand ? null : next);
  };

  const handleRuntimeVersion = (value: string) => {
    if (isGithub) {
      applyCommand(setRuntimeVersionInCommand(command, value));
      return;
    }
    onRuntimeVersion(value === baseVersion ? null : value);
  };

  const handleReset = () => {
    onCommandChange(step.id, null);
    if (isRuntimeOwner && !isGithub) onRuntimeVersion(null);
  };

  const handleCopy = async () => {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
    } catch {
      const area = document.createElement("textarea");
      area.value = command;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setIsCopied(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <aside
      aria-label="Инспектор шага"
      className="anim-fade-up absolute inset-x-0 bottom-0 z-30 max-h-[75%] overflow-y-auto border-t border-line/70 bg-panel/95 backdrop-blur-xl lg:static lg:z-auto lg:h-full lg:max-h-none lg:w-[320px] lg:shrink-0 lg:border-l lg:border-t-0"
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-start gap-3">
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10"
            style={{ boxShadow: `0 0 16px ${accent}33` }}
          >
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-[10px] font-bold uppercase tracking-wider"
              style={{ color: accent }}
            >
              Шаг {index} из {steps.length}
            </p>
            <h3 className="text-sm font-semibold leading-snug text-star">
              {step.label}
            </h3>
          </div>
          <button
            onClick={onClose}
            aria-label="Закрыть инспектор"
            className="rounded-md border border-line bg-raised p-1.5 text-dim transition hover:border-pulsar/50 hover:text-star"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="h-3.5 w-3.5"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <span className={chipClassName}>stage: {step.stage}</span>
          <span className={chipClassName}>{step.actionType || step.id}</span>
          <span className={chipClassName}>{getPlatformLabel(platform)}</span>
          {isModified && (
            <span className="rounded-md border border-flare/40 bg-flare/10 px-2 py-0.5 text-[11px] font-medium text-flare">
              изменено
            </span>
          )}
        </div>

        {hasKnobs && (
          <div className="flex flex-col gap-3 rounded-lg border border-line/70 bg-raised/40 p-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
              Тонкая настройка шага
            </p>
            {isRuntimeOwner && (
              <label className="block">
                <span className="mb-1 block text-xs text-dim">
                  {isGithub
                    ? "Версия рантайма"
                    : "Версия рантайма (образ агента)"}
                </span>
                <select
                  value={runtimeValue}
                  onChange={(event) => handleRuntimeVersion(event.target.value)}
                  className={`${fieldClassName} appearance-none`}
                >
                  {versionOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                      {option === baseVersion ? " (исходная)" : ""}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] leading-relaxed text-faint">
                  Должна совпадать с требованиями проекта: pom.xml, package.json
                  или .python-version. Версия ниже требуемой может уронить
                  сборку.
                </p>
              </label>
            )}
            {actionVersion !== null && (
              <label className="block">
                <span className="mb-1 block text-xs text-dim">
                  Версия готового действия
                </span>
                <select
                  value={actionVersion}
                  onChange={(event) =>
                    applyCommand(setActionVersion(command, event.target.value))
                  }
                  className={`${fieldClassName} appearance-none`}
                >
                  {["v4", "v5", "v6", "v7"].map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] leading-relaxed text-faint">
                  Мажорная версия чужого экшена (например actions/checkout@v4).
                  Меняют ради фиксов и новых возможностей или чтобы
                  зафиксировать версию по политике.
                </p>
              </label>
            )}
            {persistCredentials !== null && (
              <label className="flex items-center justify-between gap-2 text-xs text-dim">
                <span>persist-credentials</span>
                <input
                  type="checkbox"
                  checked={persistCredentials}
                  onChange={(event) =>
                    applyCommand(
                      setPersistCredentials(command, event.target.checked),
                    )
                  }
                  className="h-4 w-4 accent-[#5b8cff]"
                />
                <p className="text-[11px] leading-relaxed text-faint">
                  false — токен не остаётся в git-конфиге после checkout
                  (безопаснее). true нужен, только если пайплайн сам делает git
                  push или ставит теги.
                </p>
              </label>
            )}
            {dockerTag !== null && (
              <label className="block">
                <span className="mb-1 block text-xs text-dim">
                  Тег Docker-образа
                </span>
                <input
                  type="text"
                  value={dockerTag}
                  onChange={(event) =>
                    applyCommand(setDockerTag(command, event.target.value))
                  }
                  className={fieldClassName}
                />
                <p className="mt-1 text-[11px] leading-relaxed text-faint">
                  По умолчанию тег — идентификатор коммита или сборки. Свой тег
                  нужен для публикации образа в реестр, например
                  registry.example.com/app:1.4.0.
                </p>
              </label>
            )}
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
              Команда
            </p>
            <div className="flex gap-1.5">
              {isModified && (
                <button
                  onClick={handleReset}
                  className="rounded-md border border-line bg-raised px-2 py-1 text-[11px] font-medium text-dim transition hover:border-redshift/50 hover:text-redshift"
                >
                  Сбросить
                </button>
              )}
              {command && (
                <button
                  onClick={handleCopy}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition ${
                    isCopied
                      ? "border-aurora/50 text-aurora"
                      : "border-line bg-raised text-dim hover:border-pulsar/50 hover:text-star"
                  }`}
                >
                  {isCopied ? "Скопировано ✓" : "Копировать"}
                </button>
              )}
            </div>
          </div>
          {command ? (
            <textarea
              value={command}
              rows={Math.min(8, Math.max(3, command.split("\n").length + 1))}
              spellCheck={false}
              onChange={(event) => applyCommand(event.target.value)}
              className="w-full resize-y rounded-lg border border-line/70 bg-abyss p-3 font-mono text-xs leading-relaxed text-star transition focus:border-pulsar focus:outline-none focus:ring-2 focus:ring-pulsar/25"
            />
          ) : (
            <p className="rounded-lg border border-dashed border-line/70 p-3 text-xs text-faint">
              Сервер не передал команду для этого шага.
            </p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
            Что делает шаг
          </p>
          <p className="text-sm leading-relaxed text-dim">{guide.summary}</p>
        </div>

        {needs.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
              Запускается после
            </p>
            <div className="flex flex-wrap gap-1.5">
              {needs.map((item) => (
                <button
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className="rounded-full border border-pulsar/30 bg-pulsar/10 px-2.5 py-1 text-xs text-pulsar transition hover:bg-pulsar/20"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {dependents.length > 0 && (
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
              От него зависят
            </p>
            <div className="flex flex-wrap gap-1.5">
              {dependents.map((item) => (
                <button
                  key={item.id}
                  onClick={() => onSelect(item.id)}
                  className="rounded-full border border-quasar/30 bg-quasar/10 px-2.5 py-1 text-xs text-quasar transition hover:bg-quasar/20"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <a
          href={guide.docsUrl ?? getPlatformDocsUrl(platform)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-comet transition hover:brightness-125"
        >
          Документация
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3 w-3"
          >
            <path d="M7 17L17 7M9 7h8v8" />
          </svg>
        </a>
      </div>
    </aside>
  );
}
