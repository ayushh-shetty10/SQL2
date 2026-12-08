import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dagre from "@dagrejs/dagre";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import TableNode from "./TableNode";

const nodeTypes = { tableNode: TableNode };

const normalizeColumnArray = (value) => {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];

  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return [];

  return trimmed
    .slice(1, -1)
    .split(",")
    .map((column) => column.trim().replace(/^"|"$/g, ""))
    .filter(Boolean);
};

const getConstraintArrays = (constraints) => {
  const primaryKeys = [];
  const foreignKeys = [];
  const edges = [];

  (Array.isArray(constraints) ? constraints : []).forEach((constraint) => {
    const type = String(constraint.constraint_type || "").toUpperCase();
    const columns = normalizeColumnArray(constraint.columns);

    if (type.includes("PRIMARY")) primaryKeys.push(...columns);
    if (type.includes("FOREIGN")) {
      foreignKeys.push(...columns);
      const referencedColumns = normalizeColumnArray(constraint.referenced_columns);
      const targetTable = constraint.referenced_table;
      const targetSchema = constraint.referenced_schema;

      if (targetTable) {
        columns.forEach((column, index) => {
          edges.push({
            sourceTable: constraint.source_table || constraint.table_name,
            targetTable,
            targetSchema,
            sourceColumn: column,
            targetColumn: referencedColumns[index] || null,
          });
        });
      }
    }
  });

  return { primaryKeys, foreignKeys, edges };
};

const layoutNodes = (nodes, edges) => {
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({ rankdir: "LR", nodesep: 70, ranksep: 120, marginx: 40, marginy: 40 });

  nodes.forEach((node) => graph.setNode(node.id, { width: 260, height: node.measuredHeight || 220 }));
  edges.forEach((edge) => graph.setEdge(edge.source, edge.target));
  dagre.layout(graph);

  return nodes.map((node) => {
    const position = graph.node(node.id);
    return {
      ...node,
      position: {
        x: position.x - 130,
        y: position.y - (node.measuredHeight || 220) / 2,
      },
    };
  });
};

const DiagramCanvas = ({ tables, metadata, metadataErrors, selectedTable, onSelectTable, search, resetKey, onResetLayout }) => {
  const { fitView, setCenter, getNode } = useReactFlow();
  const hasInitialFit = useRef(false);
  const [manualPositions, setManualPositions] = useState({});

  const { nodes, edges } = useMemo(() => {
    const nextNodes = tables.map((table) => {
      const name = table.table_name || table.name;
      const tableMetadata = metadata[name] || { columns: [], constraints: [] };
      const tableErrors = metadataErrors[name] || {};
      const constraintDetails = getConstraintArrays(tableMetadata.constraints);

      return {
        id: name,
        type: "tableNode",
        position: { x: 0, y: 0 },
        measuredHeight: 70 + Math.min(tableMetadata.columns?.length || 0, 8) * 30,
        data: {
          label: name,
          columns: tableMetadata.columns || [],
          primaryKeys: constraintDetails.primaryKeys,
          foreignKeys: constraintDetails.foreignKeys,
          columnError: tableErrors.columnError,
          constraintError: tableErrors.constraintError,
        },
      };
    });

    const tableNames = new Set(nextNodes.map((node) => node.id));
    const nextEdges = [];

    tables.forEach((table) => {
      const sourceTable = table.table_name || table.name;
      const constraints = metadata[sourceTable]?.constraints || [];

      (Array.isArray(constraints) ? constraints : []).forEach((constraint, constraintIndex) => {
        const type = String(constraint.constraint_type || "").toUpperCase();
        if (!type.includes("FOREIGN")) return;

        const referencedTable = constraint.referenced_table;
        if (!referencedTable || !tableNames.has(referencedTable)) return;

        const columns = normalizeColumnArray(constraint.columns);
        const referencedColumns = normalizeColumnArray(constraint.referenced_columns);
        columns.forEach((column, columnIndex) => {
          const referencedColumn = referencedColumns[columnIndex];
          const edgeId = `${referencedTable}-${sourceTable}-${constraintIndex}-${columnIndex}`;
          const connected = selectedTable === sourceTable || selectedTable === referencedTable;

          nextEdges.push({
            id: edgeId,
            source: referencedTable,
            target: sourceTable,
            sourceHandle: "source",
            targetHandle: "target",
            animated: false,
            markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: connected ? "#38bdf8" : "#8294a8" },
            style: { stroke: connected ? "#38bdf8" : "#8294a8", strokeWidth: connected ? 2 : 1.25 },
            label: referencedColumn && column ? `${referencedColumn} → ${column}` : undefined,
            labelStyle: { fill: "#8294a8", fontSize: 10 },
            labelBgStyle: { fill: "#0d1a2a", fillOpacity: 0.95 },
          });
        });
      });
    });

    const laidOutNodes = layoutNodes(nextNodes, nextEdges).map((node) =>
      resetKey === 0 && manualPositions[node.id]
        ? { ...node, position: manualPositions[node.id] }
        : node
    );
    return { nodes: laidOutNodes, edges: nextEdges };
  }, [tables, metadata, metadataErrors, selectedTable, resetKey, manualPositions]);

  useEffect(() => {
    if (nodes.length > 0 && !hasInitialFit.current) {
      hasInitialFit.current = true;
      window.requestAnimationFrame(() => fitView({ padding: 0.18, duration: 400 }));
    }
  }, [nodes.length, fitView]);

  useEffect(() => {
    hasInitialFit.current = false;
  }, [tables]);

  useEffect(() => {
    if (!search) return;
    const match = tables.find((table) => {
      const name = table.table_name || table.name;
      return name.toLowerCase().includes(search.toLowerCase());
    });
    if (!match) return;
    const name = match.table_name || match.name;
    const node = getNode(name);
    if (node) setCenter(node.position.x + 130, node.position.y + 110, { zoom: 1.15, duration: 350 });
  }, [search, tables, getNode, setCenter]);

  const handleNodeClick = useCallback((_event, node) => {
    onSelectTable(node.id);
  }, [onSelectTable]);

  const handleResetLayout = useCallback(() => {
    setManualPositions({});
    onResetLayout();
    window.requestAnimationFrame(() => fitView({ padding: 0.18, duration: 400 }));
  }, [fitView, onResetLayout]);

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      onNodeClick={handleNodeClick}
      onNodeDragStop={(_event, node) => {
        setManualPositions((current) => ({ ...current, [node.id]: node.position }));
      }}
      fitView
      minZoom={0.25}
      maxZoom={2}
      nodesDraggable
      nodesConnectable={false}
      elementsSelectable
      onInit={(instance) => {
        window.requestAnimationFrame(() => instance.fitView({ padding: 0.18, duration: 400 }));
      }}
    >
      <Background gap={16} size={1} color="#263a50" />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeColor={(node) => node.id === selectedTable ? "#38bdf8" : "#263a50"}
        maskColor="rgba(7, 17, 31, 0.72)"
      />
      <button
        type="button"
        onClick={handleResetLayout}
        className="absolute right-3 top-3 z-20 h-control-sm rounded-control border border-border bg-surface px-3 text-caption font-semibold text-text-primary shadow-popover"
      >
        Reset layout
      </button>
    </ReactFlow>
  );
};

const SchemaDiagram = (props) => (
  <ReactFlowProvider>
    <DiagramCanvas {...props} />
  </ReactFlowProvider>
);

export default SchemaDiagram;
