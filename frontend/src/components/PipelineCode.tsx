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

type ConfigKind = "jenkins" | "github" | "gitlab";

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

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isBlank(line: string): boolean {
  return line.trim() === "";
}

function detectKind(content: string): ConfigKind {
  if (content.includes("pipeline {") || /^\s*stage\(/m.test(content))
    return "jenkins";
  if (/^\s*- name:/m.test(content)) return "github";
  return "gitlab";
}

function trimTail(lines: string[], start: number, end: number): number {
  let last = end;
  while (last > start && isBlank(lines[last])) last--;
  return last;
}

function gitlabJobBounds(lines: string[], index: number): LineRange | null {
  const jobKey = /^[A-Za-z_][\w.-]*:\s*$/;
  let start = -1;
  for (let i = index; i >= 0; i--) {
    if (jobKey.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    if (jobKey.test(lines[i])) {
      end = i - 1;
      break;
    }
  }
  return { start, end: trimTail(lines, start, end) };
}

function jenkinsStageBounds(lines: string[], index: number): LineRange | null {
  let start = -1;
  for (let i = index; i >= 0; i--) {
    if (/\bstage\(/.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    depth += (lines[i].match(/\{/g) ?? []).length;
    depth -= (lines[i].match(/\}/g) ?? []).length;
    if (depth <= 0) return { start, end: i };
  }
  return { start, end: lines.length - 1 };
}

function githubStepBounds(lines: string[], index: number): LineRange | null {
  let start = -1;
  let indent = 0;
  for (let i = index; i >= 0; i--) {
    const match = lines[i].match(/^(\s*)- name:/);
    if (match) {
      start = i;
      indent = match[1].length;
      break;
    }
  }
  if (start === -1) return null;
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    if (isBlank(lines[i])) continue;
    const lineIndent = indentOf(lines[i]);
    if (lineIndent <= indent && lines[i].trim().startsWith("- ")) {
      end = i - 1;
      break;
    }
    if (lineIndent < indent) {
      end = i - 1;
      break;
    }
  }
  return { start, end: trimTail(lines, start, end) };
}

function findContainer(
  lines: string[],
  index: number,
  kind: ConfigKind,
): LineRange | null {
  if (kind === "jenkins") return jenkinsStageBounds(lines, index);
  if (kind === "github") return githubStepBounds(lines, index);
  return gitlabJobBounds(lines, index);
}

function entryBounds(lines: string[], command: LineRange): LineRange {
  let start = command.start;
  let end = command.end;
  const above = (lines[start - 1] ?? "").trim();
  if (
    above === "- |-" ||
    above === "run: |-" ||
    above === "run: |" ||
    above.startsWith("sh '''")
  ) {
    start -= 1;
  }
  if ((lines[end + 1] ?? "").trim() === "'''") end += 1;
  return { start, end };
}

function buildLineMapping(content: string, steps: PipelineStep[]): LineMapping {
  const lines = content.split("\n");
  const commands = new Map<string, LineRange>();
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
      )
        end = index;
      else break;
    }
    commands.set(step.id, { start, end });
    cursor = end + 1;
  }

  const kind = detectKind(content);
  const ranges = new Map<string, LineRange>();
  const ownerByLine = new Map<number, string>();

  for (const step of steps) {
    const command = commands.get(step.id);
    if (!command) continue;
    const container = findContainer(lines, command.start, kind);
    let block = entryBounds(lines, command);
    if (container) {
      const shared = [...commands.values()].filter(
        (item) => item.start >= container.start && item.start <= container.end,
      ).length;
      if (shared === 1) block = container;
    }
    ranges.set(step.id, { start: block.start + 1, end: block.end + 1 });
    for (let line = block.start; line <= block.end; line++) {
      ownerByLine.set(line + 1, step.id);
    }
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
          Клик по узлу графа или по строке блока связывает граф и конфиг.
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
