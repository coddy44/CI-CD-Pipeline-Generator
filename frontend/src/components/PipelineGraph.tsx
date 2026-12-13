import { useCallback, useEffect, useState } from "react";
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodes,
  useNodesState,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
} from "@xyflow/react";
import type { Edge, Node } from "@xyflow/react";
import dagre from "@dagrejs/dagre";
import type { DetectedStack, Pipeline, PipelineStructure } from "../api/types";
import { CustomPipelineNode } from "./CustomPipelineNode";
import { NodeInspector } from "./NodeInspector";
import { StackBadges } from "./StackBadges";

const nodeTypes = { custom: CustomPipelineNode };

const NODE_WIDTH = 192;
const NODE_HEIGHT = 68;

const STAGE_COLORS = [
  "#5b8cff",
  "#a78bfa",
  "#22d3ee",
  "#34d399",
  "#fbbf24",
  "#f472b6",
];

interface PipelineGraphProps {
  pipeline: Pipeline | null;
  stack: DetectedStack | null;
  isLoading: boolean;
  isDemo?: boolean;
  selectedStepId: string | null;
  onSelectStep: (id: string | null) => void;
}

interface LaneBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function getLayoutedElements(nodes: Node[], edges: Edge[], direction = "LR") {
  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({ rankdir: direction, ranksep: 100, nodesep: 40 });
  nodes.forEach((node) => {
    dagreGraph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });
  edges.forEach((edge) => {
    dagreGraph.setEdge(edge.source, edge.target);
  });
  dagre.layout(dagreGraph);
  const layoutedNodes = nodes.map((node) => {
    const nodeWithPosition = dagreGraph.node(node.id);
    return {
      ...node,
      position: {
        x: nodeWithPosition.x - NODE_WIDTH / 2,
        y: nodeWithPosition.y - NODE_HEIGHT / 2,
      },
    };
  });
  return { nodes: layoutedNodes, edges };
}

function buildElements(
  structure: PipelineStructure,
  onInspect: (id: string) => void,
) {
  const rawNodes: Node[] = structure.nodes.map((node) => ({
    id: node.id,
    type: "custom",
    position: { x: 0, y: 0 },
    data: {
      label: node.label,
      stepId: node.id,
      actionType: node.actionType || node.id,
      stage: node.stage,
      onInspect,
    },
  }));
  const rawEdges: Edge[] = structure.nodes.flatMap((node) =>
    (node.needs ?? []).map((needId) => ({
      id: `e-${needId}-${node.id}`,
      source: needId,
      target: node.id,
      animated: true,
      type: "smoothstep",
      style: { stroke: "#4c5fd7", strokeWidth: 2 },
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: "#5b8cff",
        width: 16,
        height: 16,
      },
    })),
  );
  return getLayoutedElements(rawNodes, rawEdges);
}

export function PipelineGraph(props: PipelineGraphProps) {
  return (
    <ReactFlowProvider>
      <GraphCanvas {...props} />
    </ReactFlowProvider>
  );
}

function GraphCanvas({
  pipeline,
  stack,
  isLoading,
  isDemo = false,
  selectedStepId,
  onSelectStep,
}: PipelineGraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const steps = pipeline?.structure?.nodes ?? [];
  const selectedStep = steps.find((step) => step.id === selectedStepId) ?? null;
  const handleInspect = useCallback(
    (id: string) => onSelectStep(id),
    [onSelectStep],
  );

  useEffect(() => {
    if (!pipeline?.structure) {
      setNodes([]);
      setEdges([]);
      return;
    }
    const elements = buildElements(pipeline.structure, handleInspect);
    setNodes(elements.nodes);
    setEdges(elements.edges);
  }, [pipeline, handleInspect, setNodes, setEdges]);

  useEffect(() => {
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        selected: node.id === selectedStepId,
      })),
    );
  }, [selectedStepId, setNodes]);

  useEffect(() => {
    if (!selectedStepId) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onSelectStep(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedStepId, onSelectStep]);

  const notice = isDemo
    ? "Демо-режим: пример пайплайна без обращения к серверу"
    : pipeline && !pipeline.structure
      ? "Сервер не прислал структуру пайплайна — граф недоступен"
      : null;

  return (
    <div className="relative flex h-full w-full">
      <div className="relative min-w-0 flex-1">
        <StageLanes />
        <ReactFlow
          className="relative z-10"
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => onSelectStep(node.id)}
          onPaneClick={() => onSelectStep(null)}
          nodeTypes={nodeTypes}
          colorMode="dark"
          fitView
          fitViewOptions={{ padding: 0.25 }}
          minZoom={0.2}
          maxZoom={2.5}
          nodesConnectable={false}
          deleteKeyCode={null}
        >
          <Background
            variant={BackgroundVariant.Dots}
            color="#26336b"
            gap={26}
            size={1.4}
          />
          <Controls position="top-right" showInteractive={false} />
          {stack && (
            <Panel position="top-left" className="m-3 max-w-[min(70%,560px)]">
              <StackBadges stack={stack} />
            </Panel>
          )}
          {notice && (
            <Panel position="bottom-center" className="mb-3">
              <div className="rounded-full border border-flare/25 bg-abyss/80 px-3 py-1 text-[11px] text-flare/80 backdrop-blur-md">
                {notice}
              </div>
            </Panel>
          )}
          <FitViewOnChange pipeline={pipeline} />
          <RefreshHandleBounds />
        </ReactFlow>
        {!pipeline && !isLoading && <EmptyState />}
        {isLoading && <LoadingOverlay />}
      </div>
      {selectedStep && pipeline && (
        <NodeInspector
          step={selectedStep}
          steps={steps}
          platform={pipeline.platform}
          onSelect={handleInspect}
          onClose={() => onSelectStep(null)}
        />
      )}
    </div>
  );
}

function StageLanes() {
  const nodes = useNodes();
  const [offsetX, offsetY, zoom] = useStore((state) => state.transform);

  const groups = new Map<string, LaneBox>();
  nodes.forEach((node) => {
    const stage = typeof node.data.stage === "string" ? node.data.stage : "";
    if (!stage) return;
    const width = node.measured?.width ?? NODE_WIDTH;
    const height = node.measured?.height ?? NODE_HEIGHT;
    const box = groups.get(stage) ?? {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    box.minX = Math.min(box.minX, node.position.x);
    box.minY = Math.min(box.minY, node.position.y);
    box.maxX = Math.max(box.maxX, node.position.x + width);
    box.maxY = Math.max(box.maxY, node.position.y + height);
    groups.set(stage, box);
  });

  if (groups.size < 2 || zoom === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
      {[...groups.entries()].map(([stage, box], index) => {
        const color = STAGE_COLORS[index % STAGE_COLORS.length];
        const left = (box.minX - 26) * zoom + offsetX;
        const top = (box.minY - 36) * zoom + offsetY;
        const width = (box.maxX - box.minX + 52) * zoom;
        const height = (box.maxY - box.minY + 58) * zoom;
        return (
          <div
            key={stage}
            className="absolute rounded-2xl border"
            style={{
              left,
              top,
              width,
              height,
              borderColor: `${color}2e`,
              backgroundColor: `${color}0a`,
            }}
          >
            <span
              className="absolute left-3 top-1.5 text-[10px] font-bold uppercase tracking-[0.18em]"
              style={{ color: `${color}b3` }}
            >
              {stage}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function RefreshHandleBounds() {
  const updateNodeInternals = useUpdateNodeInternals();
  const nodes = useNodes();
  const ids = nodes.map((node) => node.id).join(",");

  useEffect(() => {
    if (!ids) return;
    const list = ids.split(",");
    const frame = window.requestAnimationFrame(() => updateNodeInternals(list));
    return () => window.cancelAnimationFrame(frame);
  }, [ids, updateNodeInternals]);

  useEffect(() => {
    let active = true;
    document.fonts.ready.then(() => {
      if (active && ids) updateNodeInternals(ids.split(","));
    });
    return () => {
      active = false;
    };
  }, [ids, updateNodeInternals]);

  return null;
}

function FitViewOnChange({ pipeline }: { pipeline: Pipeline | null }) {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (!pipeline?.structure) return;
    const timer = window.setTimeout(() => {
      fitView({ padding: 0.25, duration: 500 });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [pipeline, fitView]);

  return null;
}

function EmptyState() {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
      <div className="anim-fade-up flex flex-col items-center gap-4 text-center">
        <div className="relative h-20 w-20">
          <div className="absolute inset-0 rounded-full border border-pulsar/30" />
          <div className="absolute inset-3 rounded-full border border-quasar/30" />
          <div className="absolute inset-0 animate-[orbit_6s_linear_infinite]">
            <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 rounded-full bg-comet shadow-[0_0_12px_#22d3ee]" />
          </div>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="h-3 w-3 rounded-full bg-pulsar shadow-[0_0_18px_#5b8cff]" />
          </div>
        </div>
        <div>
          <p className="text-sm font-semibold text-star">Холст пуст</p>
          <p className="mt-1 max-w-[240px] text-xs text-dim">
            Сгенерируй пайплайн или открой демо — граф появится здесь
          </p>
        </div>
      </div>
    </div>
  );
}

function LoadingOverlay() {
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-void/50 backdrop-blur-[3px]">
      <div className="flex flex-col items-center gap-4">
        <div className="relative h-14 w-14">
          <div className="absolute inset-0 animate-spin rounded-full border-2 border-pulsar/20 border-t-pulsar" />
          <div className="absolute inset-2 animate-[orbit-reverse_1.6s_linear_infinite] rounded-full border-2 border-quasar/20 border-b-quasar" />
        </div>
        <p className="text-sm text-dim">Анализируем репозиторий…</p>
      </div>
    </div>
  );
}
