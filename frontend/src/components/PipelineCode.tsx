import { useEffect, useMemo, useRef, useState } from "react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";
import type { Pipeline, PipelineStep } from "../api/types";

interface PipelineCodeProps {
  pipeline: Pipeline;
  steps?: PipelineStep[];
  selectedStepId?: string | null;
  onSelectStep?: (id: string | null) => void;
}

interface LineMapping {
  highlighted: Set<number>;
  ownerByLine: Map<number, string>;
}

const buttonClassName =
  "rounded-md border border-line bg-raised px-3 py-1.5 text-xs font-medium text-dim transition hover:border-pulsar/50 hover:text-star";

function getLanguage(fileName: string) {
  if (fileName.toLowerCase().includes("jenkins")) return "groovy";
  if (fileName.endsWith(".yml") || fileName.endsWith(".yaml")) return "yaml";
  return "text";
}

function buildLineMapping(
  content: string,
  step: PipelineStep | null,
): LineMapping {
  const empty: LineMapping = { highlighted: new Set(), ownerByLine: new Map() };
  const command = step?.details?.command ?? "";
  const commandLines = new Set(
    command
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
  );
  if (!step || commandLines.size === 0) return empty;

  const mapping: LineMapping = {
    highlighted: new Set(),
    ownerByLine: new Map(),
  };
  content.split("\n").forEach((line, index) => {
    if (commandLines.has(line.trim())) {
      mapping.highlighted.add(index + 1);
      mapping.ownerByLine.set(index + 1, step.id);
    }
  });
  return mapping;
}

export function PipelineCode({
  pipeline,
  steps = [],
  selectedStepId = null,
  onSelectStep,
}: PipelineCodeProps) {
  const [isCopied, setIsCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? null;
  const mapping = useMemo(
    () => buildLineMapping(pipeline.content, selectedStep),
    [pipeline.content, selectedStep],
  );

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (mapping.highlighted.size === 0) return;
    const firstLine = Math.min(...mapping.highlighted);
    const code = scrollRef.current?.querySelector("code");
    const line = code?.children[firstLine - 1];
    line?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [mapping]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pipeline.content);
    } catch {
      const area = document.createElement("textarea");
      area.value = pipeline.content;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setIsCopied(true);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setIsCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([pipeline.content], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = pipeline.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLineClick = (lineNumber: number) => {
    if (!onSelectStep) return;
    const owner = mapping.ownerByLine.get(lineNumber);
    if (!owner) return;
    onSelectStep(owner === selectedStepId ? null : owner);
  };

  return (
    <div className="anim-fade-up flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-md border border-line bg-abyss/80 px-2.5 py-1 font-mono text-xs text-comet">
          {pipeline.fileName}
        </span>
        <div className="flex gap-2">
          <button
            onClick={handleCopy}
            className={`${buttonClassName} ${isCopied ? "!border-aurora/50 !text-aurora" : ""}`}
          >
            {isCopied ? "Скопировано ✓" : "Скопировать"}
          </button>
          <button onClick={handleDownload} className={buttonClassName}>
            Скачать
          </button>
        </div>
      </div>
      {selectedStep && mapping.highlighted.size > 0 && (
        <p className="text-[11px] text-faint">
          Подсвечены строки шага «{selectedStep.label}». Клик по строке снимет
          выбор.
        </p>
      )}
      <div
        ref={scrollRef}
        className="max-h-[420px] overflow-auto rounded-lg border border-line/70 lg:max-h-none"
      >
        <SyntaxHighlighter
          language={getLanguage(pipeline.fileName)}
          style={vscDarkPlus}
          showLineNumbers={true}
          wrapLines={true}
          customStyle={{
            margin: 0,
            padding: "1rem",
            background: "#070b1a",
            fontSize: "0.78rem",
            fontFamily: "'JetBrains Mono', ui-monospace, monospace",
          }}
          lineNumberStyle={{ color: "#3d4a80", minWidth: "2.2em" }}
          lineProps={(lineNumber: number) => {
            const isHighlighted = mapping.highlighted.has(lineNumber);
            return {
              onClick: isHighlighted
                ? () => handleLineClick(lineNumber)
                : undefined,
              style: isHighlighted
                ? {
                    background: "rgba(91, 140, 255, 0.14)",
                    boxShadow: "inset 2px 0 0 #5b8cff",
                    borderRadius: 2,
                    cursor: onSelectStep ? "pointer" : undefined,
                  }
                : undefined,
            };
          }}
        >
          {pipeline.content}
        </SyntaxHighlighter>
      </div>
    </div>
  );
}
