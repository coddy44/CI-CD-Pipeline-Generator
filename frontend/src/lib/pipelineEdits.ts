import { parse } from "yaml";
import type { Pipeline, PipelineStep } from "../api/types";

export interface PipelineEdits {
  version: string | null;
  commands: Record<string, string>;
}

export interface CommandRange {
  start: number;
  end: number;
}

export const EMPTY_EDITS: PipelineEdits = { version: null, commands: {} };

export const VERSION_OPTIONS: Record<string, string[]> = {
  JAVA: ["11", "17", "21", "25"],
  TYPESCRIPT: ["18", "20", "22", "24"],
  JAVASCRIPT: ["18", "20", "22", "24"],
  PYTHON: ["3.10", "3.11", "3.12", "3.13"],
};

export function countEdits(edits: PipelineEdits): number {
  return (edits.version ? 1 : 0) + Object.keys(edits.commands).length;
}

export function getRuntimeVersionStepId(steps: PipelineStep[], platform: string): string | null {
  if (platform === "GITHUB_ACTIONS") {
    return steps.find((step) => step.id === "setup")?.id ?? null;
  }
  return steps[0]?.id ?? null;
}

export function getRuntimeVersionFromCommand(command: string): string | null {
  const match = command.match(/(?:java-version|node-version|python-version):\s*'?([0-9][0-9.]*)'?/);
  return match ? match[1] : null;
}

export function setRuntimeVersionInCommand(command: string, version: string): string {
  return command.replace(
    /((?:java-version|node-version|python-version):\s*'?)[0-9][0-9.]*('?)/g,
    `$1${version}$2`,
  );
}

export function getActionVersion(command: string): string | null {
  const match = command.match(/uses:\s*[\w./-]+@(v\d+)/);
  return match ? match[1] : null;
}

export function setActionVersion(command: string, version: string): string {
  return command.replace(/(uses:\s*[\w./-]+@)v\d+/g, `$1${version}`);
}

export function getPersistCredentials(command: string): boolean | null {
  const match = command.match(/persist-credentials:\s*(true|false)/);
  return match ? match[1] === "true" : null;
}

export function setPersistCredentials(command: string, value: boolean): string {
  return command.replace(/persist-credentials:\s*(true|false)/g, `persist-credentials: ${value}`);
}

export function getDockerTag(command: string): string | null {
  const match = command.match(/-t\s+"?([^"\s]+)"?/);
  if (!match) return null;
  const index = match[1].lastIndexOf(":");
  return index === -1 ? "" : match[1].slice(index + 1);
}

export function setDockerTag(command: string, tag: string): string {
  return command.replace(/(-t\s+"?)([^"\s]+)("?)/g, (_all, pre, full, post) => {
    const index = full.lastIndexOf(":");
    const name = index === -1 ? full : full.slice(0, index);
    return `${pre}${name}:${tag}${post}`;
  });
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

function indentOf(line: string): string {
  return line.match(/^\s*/)?.[0] ?? "";
}

export function findCommandRanges(content: string, steps: PipelineStep[]): Map<string, CommandRange> {
  const lines = content.split("\n");
  const ranges = new Map<string, CommandRange>();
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
      if (index < lines.length && lineVariants(lines[index]).includes(commandLines[k])) end = index;
      else break;
    }
    ranges.set(step.id, { start, end });
    cursor = end + 1;
  }
  return ranges;
}

function spliceCommand(lines: string[], range: CommandRange, command: string): string[] {
  const opener = (lines[range.start - 1] ?? "").trim();
  const indent = indentOf(lines[range.start]);
  const fresh = command.split("\n");
  const head = lines.slice(0, range.start);
  const tail = lines.slice(range.end + 1);

  if (opener === "run: |-" || opener === "- |-" || opener.startsWith("sh '''")) {
    return [...head, ...fresh.map((line) => indent + line), ...tail];
  }

  const trimmed = lines[range.start].trim();
  const bodyIndent = indent + "  ";
  if (fresh.length > 1) {
    const block = trimmed.startsWith("run:")
      ? [indent + "run: |-", ...fresh.map((line) => bodyIndent + line)]
      : trimmed.startsWith("sh ")
        ? [indent + "sh '''", ...fresh.map((line) => bodyIndent + line), indent + "'''"]
        : [indent + "- |-", ...fresh.map((line) => bodyIndent + line)];
    return [...head, ...block, ...tail];
  }

  const payload = fresh[0];
  const sh = trimmed.match(/^sh (['"])([\s\S]*)\1$/);
  let replacement: string;
  if (sh) {
    const quote = sh[1];
    replacement = payload.includes(quote)
      ? `${indent}sh '''\n${bodyIndent}${payload}\n${indent}'''`
      : `${indent}sh ${quote}${payload}${quote}`;
  } else if (trimmed.startsWith("run: ")) {
    replacement = indent + "run: " + payload;
  } else {
    replacement = indent + "- " + payload;
  }
  return [...head, replacement, ...tail];
}

function patchVersion(content: string, baseVersion: string, nextVersion: string): string {
  const markers = /(temurin-|node:|python:|java-version:|node-version:|python-version:)/;
  return content
    .split("\n")
    .map((line) => (markers.test(line) ? line.split(baseVersion).join(nextVersion) : line))
    .join("\n");
}

export function applyEdits(
  pipeline: Pipeline,
  steps: PipelineStep[],
  edits: PipelineEdits,
  baseVersion: string,
): string {
  let lines = pipeline.content.split("\n");
  const ranges = findCommandRanges(pipeline.content, steps);
  const changed = steps
    .filter((step) => getCommandOverride(step, edits) !== null)
    .sort((a, b) => (ranges.get(b.id)?.start ?? 0) - (ranges.get(a.id)?.start ?? 0));
  for (const step of changed) {
    const range = ranges.get(step.id);
    if (range) lines = spliceCommand(lines, range, edits.commands[step.id]);
  }
  let content = lines.join("\n");
  if (edits.version && edits.version !== baseVersion) {
    content = patchVersion(content, baseVersion, edits.version);
  }
  return content;
}

export function getCommandOverride(step: PipelineStep, edits: PipelineEdits): string | null {
  const value = edits.commands[step.id];
  if (value === undefined) return null;
  return value === (step.details?.command ?? "") ? null : value;
}

export function getModifiedStepIds(steps: PipelineStep[], edits: PipelineEdits): string[] {
  return steps.filter((step) => getCommandOverride(step, edits) !== null).map((step) => step.id);
}

export function getEffectiveSteps(steps: PipelineStep[], edits: PipelineEdits): PipelineStep[] {
  return steps.map((step) => {
    const override = getCommandOverride(step, edits);
    return override === null ? step : { ...step, details: { command: override } };
  });
}

export function validateConfig(content: string, fileName: string): string | null {
  if (!/\.(yml|yaml)$/.test(fileName)) return null;
  try {
    parse(content);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : "Некорректный YAML";
  }
}