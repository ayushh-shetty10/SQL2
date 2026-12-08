import { Handle, Position } from "@xyflow/react";
import { KeyRound, Link2 } from "lucide-react";

const TableNode = ({ data, selected }) => {
  const pkColumns = new Set(data.primaryKeys || []);
  const fkColumns = new Set(data.foreignKeys || []);

  return (
    <div className={`w-[260px] overflow-hidden rounded-panel border bg-surface shadow-panel ${selected ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
      <Handle type="target" position={Position.Left} id="target" className="!size-2.5 !border !border-surface !bg-primary" />
      <Handle type="source" position={Position.Right} id="source" className="!size-2.5 !border !border-surface !bg-primary" />

      <div className="flex h-11 items-center justify-between border-b border-divider px-3">
        <p className="min-w-0 truncate text-small font-semibold text-text-primary">{data.label}</p>
        <span className="font-mono text-caption text-text-muted">table</span>
      </div>

      <div className="max-h-64 overflow-y-auto py-1">
        {data.columnError ? (
          <p className="px-3 py-3 text-caption leading-5 text-error">Column metadata unavailable</p>
        ) : data.columns.length === 0 ? (
          <p className="px-3 py-3 text-caption text-text-muted">No columns returned</p>
        ) : data.columns.map((column) => {
          const name = column.column_name;
          const isPrimary = pkColumns.has(name);
          const isForeign = fkColumns.has(name);
          return (
            <div key={name} className="grid grid-cols-[22px_minmax(0,1fr)_86px] items-center gap-1 px-2 py-1.5 text-caption">
              <span className="flex items-center gap-1 text-primary">
                {isPrimary && <KeyRound className="size-3" aria-label="Primary key" />}
                {isForeign && <Link2 className="size-3 text-info" aria-label="Foreign key" />}
              </span>
              <span className="truncate font-mono text-text-primary" title={name}>{name}</span>
              <span className="truncate text-right text-text-muted" title={column.data_type}>{column.data_type || column.information_schema_type}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default TableNode;
