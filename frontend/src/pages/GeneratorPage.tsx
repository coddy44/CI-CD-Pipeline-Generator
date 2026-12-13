import { useMemo, useState } from "react";
import { generatePipeline, BackendError } from "../api/client";
import type { GenerateResponse } from "../api/types";
import { getPlatformLabel } from "../constants";
import { DEMO_RESPONSE } from "../demo/demoPipeline";
import {
  EMPTY_EDITS,
  applyEdits,
  countEdits,
  getCommandOverride,
  getEffectiveSteps,
  getModifiedStepIds,
  validateConfig,
} from "../lib/pipelineEdits";
import type { PipelineEdits } from "../lib/pipelineEdits";
import { RepoForm } from "../components/RepoForm";
import { WarningsList } from "../components/WarningsList";
import { PipelineGraph } from "../components/PipelineGraph";
import { PipelineCode } from "../components/PipelineCode";
import { PipelineDiff } from "../components/PipelineDiff";
import { ConfigControls } from "../components/ConfigControls";
import { NodeInspector } from "../components/NodeInspector";
import { CosmicBackground } from "../components/CosmicBackground";

const skeletonWidths = [92, 78, 85, 64, 88, 70, 52];

export function GeneratorPage() {
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [edits, setEdits] = useState<PipelineEdits>(EMPTY_EDITS);
  const [baseBranch, setBaseBranch] = useState("main");
  const [view, setView] = useState<"file" | "diff">("file");

  const steps = useMemo(
    () => result?.pipeline.structure?.nodes ?? [],
    [result],
  );
  const baseVersion = result?.detectedStack.languageVersion ?? "";
  const editedContent = useMemo(() => {
    if (!result) return "";
    return applyEdits(result.pipeline, steps, edits, baseVersion, baseBranch);
  }, [result, steps, edits, baseVersion, baseBranch]);
  const effectiveSteps = useMemo(
    () => getEffectiveSteps(steps, edits),
    [steps, edits],
  );
  const modifiedStepIds = useMemo(
    () => getModifiedStepIds(steps, edits),
    [steps, edits],
  );
  const validationError = useMemo(
    () =>
      result ? validateConfig(editedContent, result.pipeline.fileName) : null,
    [result, editedContent],
  );
  const totalEdits = countEdits(edits);
  const shownView = totalEdits > 0 ? view : "file";
  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? null;

  const resetEdits = () => {
    setEdits(EMPTY_EDITS);
    setView("file");
  };

  const handleGenerate = async (
    repoUrl: string,
    ciPlatform: string,
    branch?: string,
  ) => {
    setIsLoading(true);
    setError(null);
    setResult(null);
    setIsDemo(false);
    setSelectedStepId(null);
    resetEdits();
    try {
      const data = await generatePipeline({ repoUrl, ciPlatform, branch });
      setBaseBranch(branch?.trim() || data.detectedStack.defaultBranch);
      setResult(data);
    } catch (err) {
      if (err instanceof BackendError) {
        setError(
          `${err.message}${err.details.length ? ": " + err.details.join(", ") : ""}`,
        );
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Произошла неизвестная ошибка");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleDemo = () => {
    setError(null);
    setSelectedStepId(null);
    resetEdits();
    if (isDemo) {
      setIsDemo(false);
      setResult(null);
      return;
    }
    setBaseBranch(DEMO_RESPONSE.detectedStack.defaultBranch);
    setIsDemo(true);
    setResult(DEMO_RESPONSE);
  };

  const handleCommandChange = (id: string, value: string | null) => {
    setEdits((current) => {
      const commands = { ...current.commands };
      if (value === null) delete commands[id];
      else commands[id] = value;
      return { ...current, commands };
    });
  };

  return (
    <div className="relative min-h-dvh">
      <CosmicBackground />

      <div className="relative z-10 grid min-h-dvh grid-cols-1 lg:h-dvh lg:grid-cols-[400px_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
        <section className="border-b border-line/60 bg-panel/70 backdrop-blur-xl lg:col-start-1 lg:row-start-1 lg:max-h-[70dvh] lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <header className="flex items-center gap-3 border-b border-line/50 px-5 py-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-pulsar/25 to-quasar/25 shadow-[0_0_18px_rgba(91,140,255,0.25)] ring-1 ring-pulsar/40">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                className="h-5 w-5 text-pulsar"
              >
                <circle cx="12" cy="12" r="3.5" />
                <ellipse
                  cx="12"
                  cy="12"
                  rx="10"
                  ry="4.2"
                  transform="rotate(-24 12 12)"
                />
                <circle
                  cx="19.5"
                  cy="6.5"
                  r="1.2"
                  fill="currentColor"
                  stroke="none"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-star">
                CI/CD Pipeline Generator
              </h1>
              <p className="text-xs text-faint">
                Пайплайн из репозитория за один запуск
              </p>
            </div>
          </header>

          <div className="flex flex-col gap-4 p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">
              Параметры запуска
            </p>
            <RepoForm onSubmit={handleGenerate} isLoading={isLoading} />
            <button
              type="button"
              onClick={handleToggleDemo}
              className="w-full rounded-lg border border-line bg-raised/60 px-4 py-2 text-xs font-medium text-dim transition hover:border-comet/50 hover:text-comet"
            >
              {isDemo ? "Закрыть демо-пайплайн" : "Демо-пайплайн без сервера"}
            </button>
            {result && !isLoading && (
              <ConfigControls
                language={result.detectedStack.language}
                platform={result.pipeline.platform}
                baseVersion={baseVersion}
                baseBranch={baseBranch}
                edits={edits}
                onVersion={(version) =>
                  setEdits((current) => ({ ...current, version }))
                }
                onBranch={(branch) =>
                  setEdits((current) => ({ ...current, branch }))
                }
                onResetAll={resetEdits}
              />
            )}
            {error && (
              <div className="anim-fade-up rounded-lg border border-redshift/30 bg-redshift/10 p-3 text-sm text-redshift">
                <strong className="font-semibold">Ошибка:</strong> {error}
              </div>
            )}
            {result && <WarningsList warnings={result.warnings} />}
          </div>
        </section>

        <main
          aria-label="Холст визуализации"
          className="relative flex h-[440px] lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:h-full"
        >
          <div className="relative min-w-0 flex-1">
            <PipelineGraph
              pipeline={result?.pipeline ?? null}
              stack={result?.detectedStack ?? null}
              isLoading={isLoading}
              isDemo={isDemo}
              selectedStepId={selectedStepId}
              modifiedStepIds={modifiedStepIds}
              onSelectStep={setSelectedStepId}
            />
          </div>
          {selectedStep && result && (
            <NodeInspector
              step={selectedStep}
              steps={steps}
              platform={result.pipeline.platform}
              commandOverride={getCommandOverride(selectedStep, edits)}
              onCommandChange={handleCommandChange}
              onSelect={setSelectedStepId}
              onClose={() => setSelectedStepId(null)}
            />
          )}
        </main>

        <section className="border-t border-line/60 bg-panel/70 backdrop-blur-xl lg:col-start-1 lg:row-start-2 lg:min-h-0 lg:overflow-y-auto lg:border-r">
          <div className="p-5 pt-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.22em] text-faint">
                Исходный код
              </h2>
              <div className="flex items-center gap-2">
                {totalEdits > 0 && (
                  <div className="flex overflow-hidden rounded-md border border-line">
                    <button
                      onClick={() => setView("file")}
                      className={`px-2 py-1 text-[11px] font-medium transition ${
                        shownView === "file"
                          ? "bg-pulsar/20 text-pulsar"
                          : "text-dim hover:text-star"
                      }`}
                    >
                      Файл
                    </button>
                    <button
                      onClick={() => setView("diff")}
                      className={`px-2 py-1 text-[11px] font-medium transition ${
                        shownView === "diff"
                          ? "bg-flare/20 text-flare"
                          : "text-dim hover:text-star"
                      }`}
                    >
                      Diff · {totalEdits}
                    </button>
                  </div>
                )}
                {result && (
                  <span className="rounded-full border border-comet/30 bg-comet/10 px-2 py-0.5 text-[10px] font-medium text-comet">
                    {getPlatformLabel(result.pipeline.platform)}
                  </span>
                )}
              </div>
            </div>

            {validationError && totalEdits > 0 && (
              <div className="anim-fade-up mb-3 rounded-lg border border-redshift/30 bg-redshift/10 p-3 text-xs text-redshift">
                <strong className="font-semibold">Конфиг невалиден:</strong>{" "}
                {validationError}
              </div>
            )}

            {isLoading ? (
              <div className="flex flex-col gap-2">
                {skeletonWidths.map((width, index) => (
                  <div
                    key={index}
                    className="skeleton h-4 rounded"
                    style={{ width: `${width}%` }}
                  />
                ))}
              </div>
            ) : result ? (
              shownView === "diff" ? (
                <PipelineDiff
                  original={result.pipeline.content}
                  edited={editedContent}
                />
              ) : (
                <PipelineCode
                  pipeline={{ ...result.pipeline, content: editedContent }}
                  steps={effectiveSteps}
                  selectedStepId={selectedStepId}
                  onSelectStep={setSelectedStepId}
                />
              )
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line/80 px-4 py-8 text-center">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-6 w-6 text-faint"
                >
                  <path d="M8 6l-6 6 6 6" />
                  <path d="M16 6l6 6-6 6" />
                </svg>
                <p className="text-sm text-dim">
                  Здесь появится готовый конфиг
                </p>
                <p className="text-xs text-faint">
                  Заполни параметры запуска и нажми «Сгенерировать»
                </p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
