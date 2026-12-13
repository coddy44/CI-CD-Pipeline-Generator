import { useEffect, useRef, useState } from "react";
import type { PipelineStep } from "../api/types";
import {
  getPlatformDocsUrl,
  getPlatformLabel,
  getStepGuide,
} from "../constants";
import { getStepAppearance } from "./CustomPipelineNode";

interface NodeInspectorProps {
  step: PipelineStep;
  steps: PipelineStep[];
  platform: string;
  commandOverride: string | null;
  onCommandChange: (id: string, value: string | null) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
}

const chipClassName =
  "rounded-md border border-line bg-abyss/80 px-2 py-0.5 font-mono text-[11px] text-dim";

export function NodeInspector({
  step,
  steps,
  platform,
  commandOverride,
  onCommandChange,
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
  const isActionRef = originalCommand.trimStart().startsWith("uses:");
  const index = steps.findIndex((item) => item.id === step.id) + 1;
  const dependents = steps.filter((item) => item.needs.includes(step.id));
  const needs = steps.filter((item) => step.needs.includes(item.id));

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => setIsCopied(false), [step.id]);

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
          {commandOverride !== null && (
            <span className="rounded-md border border-flare/40 bg-flare/10 px-2 py-0.5 text-[11px] font-medium text-flare">
              изменено
            </span>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-faint">
              {isActionRef ? "Действие" : "Команда"}
            </p>
            <div className="flex gap-1.5">
              {commandOverride !== null && (
                <button
                  onClick={() => onCommandChange(step.id, null)}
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
          {isActionRef ? (
            <>
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line/70 bg-abyss p-3 font-mono text-xs leading-relaxed text-star">
                {originalCommand}
              </pre>
              <p className="mt-1.5 text-[11px] leading-relaxed text-faint">
                Это ссылка на готовое действие. Версию рантайма меняй в панели
                «Тонкая настройка».
              </p>
            </>
          ) : command ? (
            <textarea
              value={command}
              rows={Math.min(8, Math.max(3, command.split("\n").length + 1))}
              spellCheck={false}
              onChange={(event) =>
                onCommandChange(
                  step.id,
                  event.target.value === originalCommand
                    ? null
                    : event.target.value,
                )
              }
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
