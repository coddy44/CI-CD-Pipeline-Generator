import { Handle, Position } from "@xyflow/react";
import { getStepAppearance } from "./stepAppearance";

export interface PipelineNodeData {
  label: string;
  stepId: string;
  actionType: string;
  onInspect: (id: string) => void;
}

export function CustomPipelineNode({
  data,
  selected,
}: {
  data: PipelineNodeData;
  selected?: boolean;
}) {
  const { accent, Icon } = getStepAppearance(data);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      data.onInspect(data.stepId);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      title={data.label}
      onKeyDown={handleKeyDown}
      className="anim-node-in relative w-48 cursor-pointer rounded-xl border bg-raised/95 p-3 backdrop-blur-sm transition hover:brightness-110"
      style={{
        borderColor: selected ? accent : `${accent}59`,
        boxShadow: selected
          ? `0 0 0 2px ${accent}, 0 0 30px ${accent}55, 0 10px 28px rgba(2, 4, 12, 0.6)`
          : `0 0 22px ${accent}26, 0 10px 28px rgba(2, 4, 12, 0.6)`,
      }}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="border-2!"
        style={{
          width: 12,
          height: 12,
          left: 0,
          top: "50%",
          transform: "translate(-50%, -50%)",
          background: "#0a1024",
          borderColor: accent,
        }}
      />
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/5 ring-1 ring-white/10">
          <Icon className="h-5 w-5" />
        </div>
        <div className="flex min-w-0 flex-col">
          <span
            className="text-[10px] font-bold uppercase tracking-wider"
            style={{ color: accent }}
          >
            Step
          </span>
          <span className="truncate text-sm font-semibold text-star">
            {data.label}
          </span>
        </div>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="border-2!"
        style={{
          width: 12,
          height: 12,
          right: 0,
          left: "auto",
          top: "50%",
          transform: "translate(50%, -50%)",
          background: "#0a1024",
          borderColor: accent,
        }}
      />
    </div>
  );
}
