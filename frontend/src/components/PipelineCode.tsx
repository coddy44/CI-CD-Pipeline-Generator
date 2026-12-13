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

interface LineRange {
  start: number;
  end: number;
}

interface LineMapping {
  ranges: Map<string, LineRange>;
  ownerByLine: Map<number, string>;
}

const buttonClassName =
  "rounded-md border border-line bg-raised px-3 py-1.5 text-xs font-medium text-dim transition hover:border-pulsar/50 hover:text-star";

function getLanguage(fileName: string) {
  if (fileName.toLowerCase().includes("jenkins")) return "groovy";
  if (fileName.endsWith(".yml") || fileName.endsWith(".yaml")) return "yaml";
  return "text";
}

function lineVariants(line: string): string[] {
  const trimmed = line.trim();
  const variants = [trimmed];
  if (trimmed.startsWith("- ")) variants.push(trimmed.slice(2).trim());
  if (trimmed.startsWith("run: ")) variants.push(trimmed.slice(5).trim());
  const sh = trimmed.match(/^sh\s+(['"])([\s\S]*)\1$/);
  if (sh) variants.push(sh[2]);
  return variants;
}

function buildLineMapping(content: string, steps: PipelineStep[]): LineMapping {
  const lines = content.split("\n");
  const ranges = new Map<string, LineRange>();
  const ownerByLine = new Map<number, string>();
  let cursor = 0;

  for (const step of steps) {
    const commandLines = (step.details?.command ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (commandLines.length === 0) continue;

    let start = -1;
    for (let i = cursor; i < lines.length; i++) {
      if (lineVariants(lines[i]).includes(commandLines[0])) {
        start = i;
        break;
      }
    }
    if (start === -1) continue;

    let end = start;
    for (let k = 1; k < commandLines.length; k++) {
      const index = start + k;
      if (
        index < lines.length &&
        lineVariants(lines[index]).includes(commandLines[k])
      ) {
        end = index;
      } else {
        break;
      }
    }

    let rangeStart = start;
    const above = lines[start - 1]?.trim();
    if (above === "- |-" || above === "run: |-" || above === "run: |") {
      rangeStart = start - 1;
    }
    for (let i = rangeStart - 1; i >= Math.max(0, rangeStart - 3); i--) {
      const trimmed = lines[i].trim();
      if (
        trimmed === `- name: ${step.label}` ||
        trimmed.startsWith(`stage('${step.stage}')`) ||
        trimmed === `${step.id}:`
      ) {
        rangeStart = i;
        break;
      }
    }

    ranges.set(step.id, { start: rangeStart + 1, end: end + 1 });
    for (let line = rangeStart + 1; line <= end + 1; line++) {
      ownerByLine.set(line, step.id);
    }
    cursor = end + 1;
  }

  return { ranges, ownerByLine };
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

  const mapping = useMemo(
    () => buildLineMapping(pipeline.content, steps),
    [pipeline.content, steps],
  );
  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? null;
  const selectedRange = selectedStepId
    ? (mapping.ranges.get(selectedStepId) ?? null)
    : null;

  const highlighted = useMemo(() => {
    const lines = new Set<number>();
    if (!selectedRange) return lines;
    for (let line = selectedRange.start; line <= selectedRange.end; line++) {
      lines.add(line);
    }
    return lines;
  }, [selectedRange]);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!selectedRange) return;
    const code = scrollRef.current?.querySelector("code");
    const line = code?.children[selectedRange.start - 1];
    line?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [selectedRange]);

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

      {selectedStep && selectedRange && (
        <p className="text-[11px] text-faint">
          Шаг «{selectedStep.label}» — строки {selectedRange.start}–
          {selectedRange.end}. Повторный клик по строке снимает выбор.
        </p>
      )}
      {selectedStep && !selectedRange && (
        <p className="text-[11px] text-flare/80">
          Для шага «{selectedStep.label}» не удалось найти строки в файле.
        </p>
      )}
      {!selectedStep && steps.length > 0 && (
        <p className="text-[11px] text-faint">
          Клик по узлу графа или по строке команды связывает граф и конфиг.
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
            const isHighlighted = highlighted.has(lineNumber);
            const isOwnable = mapping.ownerByLine.has(lineNumber);
            return {
              className: isOwnable ? "code-line-ownable" : undefined,
              onClick: isOwnable
                ? () => handleLineClick(lineNumber)
                : undefined,
              style: isHighlighted
                ? {
                    background: "rgba(91, 140, 255, 0.16)",
                    boxShadow: "inset 2px 0 0 #5b8cff",
                    borderRadius: 2,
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
