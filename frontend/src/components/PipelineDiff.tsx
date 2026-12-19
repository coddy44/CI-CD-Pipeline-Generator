import { useMemo } from "react";
import { diffLines } from "../lib/lineDiff";

interface PipelineDiffProps {
  original: string;
  edited: string;
}

const rowClassName: Record<string, string> = {
  same: "text-dim/70",
  add: "bg-aurora/10 text-aurora",
  del: "bg-redshift/10 text-redshift/90 line-through decoration-redshift/50",
};

const rowSign: Record<string, string> = { same: " ", add: "+", del: "−" };

export function PipelineDiff({ original, edited }: PipelineDiffProps) {
  const rows = useMemo(() => diffLines(original, edited), [original, edited]);
  const added = rows.filter((row) => row.type === "add").length;
  const removed = rows.filter((row) => row.type === "del").length;

  return (
    <div className="anim-fade-up flex flex-col gap-2">
      <p className="text-[11px] text-faint">
        <span className="text-aurora">+{added}</span> /{" "}
        <span className="text-redshift">−{removed}</span> строк относительно
        сгенерированного файла
      </p>
      <div className="max-h-[420px] overflow-auto rounded-lg border border-line/70 bg-abyss lg:max-h-none">
        <pre className="p-3 font-mono text-xs leading-relaxed">
          {rows.map((row, index) => (
            <div
              key={index}
              className={`whitespace-pre-wrap break-words px-1 ${rowClassName[row.type]}`}
            >
              <span className="mr-2 select-none opacity-70">
                {rowSign[row.type]}
              </span>
              {row.text || " "}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}
