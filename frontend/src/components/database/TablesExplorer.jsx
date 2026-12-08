import { Database } from "lucide-react";

const TablesExplorer = ({ tables, selectedTable, onSelect }) => (
  <aside className="flex min-h-0 w-full flex-col border-b border-divider bg-surface lg:w-72 lg:border-b-0 lg:border-r">
    <div className="flex-1 overflow-y-auto p-2">
      {tables.length === 0 ? (
        <p className="px-3 py-6 text-center text-small text-text-muted">No tables found</p>
      ) : tables.map((table) => {
        const name = table.table_name || table.name;
        const active = selectedTable === name;
        return (
          <button
            key={name}
            type="button"
            onClick={() => onSelect(name)}
            className={`mb-1 flex h-11 w-full items-center gap-3 rounded-control border px-3 text-left text-small ${active ? "border-border bg-accent text-accent-foreground" : "border-transparent text-text-secondary hover:border-divider hover:bg-surface-raised hover:text-text-primary"}`}
          >
            <Database className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate font-mono">{name}</span>
            <span className="font-mono text-caption text-text-muted">{table.object_type || "table"}</span>
          </button>
        );
      })}
    </div>
  </aside>
);

export default TablesExplorer;
