import { lazy, Suspense, useMemo, useState } from "react";
import { ArrowLeft, Database, RefreshCw } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { useConnections } from "../hooks/useConnections";
import { useDatabaseWorkspace } from "../hooks/useDatabaseWorkspace";
import WorkspaceHeader from "../components/database/WorkspaceHeader";
import TablesExplorer from "../components/database/TablesExplorer";
import TableInspector from "../components/database/TableInspector";
import SqlWorkspace from "../components/database/SqlWorkspace";
const SchemaDiagram = lazy(() => import("../components/database/SchemaDiagram"));

const DatabaseWorkspace = () => {
  const { id } = useParams();
  const { connections, loading: loadingConnections } = useConnections();
  const connection = connections.find((item) => item.id === id);
  const workspace = useDatabaseWorkspace(id);
  const [view, setView] = useState("Schema Diagram");
  const [search, setSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  const filteredTables = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return workspace.tables;
    return workspace.tables.filter((table) => {
      const name = table.table_name || table.name || "";
      return name.toLowerCase().includes(query);
    });
  }, [search, workspace.tables]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await workspace.refresh();
      if (workspace.selectedTable) {
        await workspace.refreshInspectorTab(workspace.inspectorTab);
      }
      setResetKey((current) => current + 1);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSchemaChange = (schema) => {
    setSearch("");
    workspace.setSelectedSchema(schema);
  };

  if (loadingConnections) {
    return (
      <main className="mx-auto min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        <div className="h-24 animate-pulse rounded-panel bg-surface-raised" />
      </main>
    );
  }

  if (!connection) {
    return (
      <main className="mx-auto min-w-0 max-w-3xl px-4 py-10 text-center sm:px-6">
        <h1 className="text-page-title font-semibold text-text-primary">Database not found</h1>
        <p className="mt-2 text-small text-text-secondary">It may have been deleted or is no longer available.</p>
        <Link to="/databases" className="mt-6 inline-flex h-control items-center gap-2 rounded-control border border-border px-4 text-small font-semibold text-text-primary">
          <ArrowLeft className="size-4" aria-hidden="true" /> Back to databases
        </Link>
      </main>
    );
  }

  return (
    <main className="min-w-0 bg-background">
      <WorkspaceHeader
        connection={connection}
        schemas={workspace.schemas}
        selectedSchema={workspace.selectedSchema}
        onSchemaChange={handleSchemaChange}
        onRefresh={handleRefresh}
        refreshing={refreshing}
        loadingSchemas={workspace.loadingSchemas}
        view={view}
        onViewChange={setView}
        search={search}
        onSearch={setSearch}
      />

      {(workspace.loadingSchemas || workspace.loadingTables) && (
        <div className="flex h-9 items-center gap-2 border-b border-divider bg-surface px-4 font-mono text-caption text-text-muted sm:px-6 lg:px-8">
          <RefreshCw className="size-3.5 animate-spin" aria-hidden="true" /> Loading schema metadata
        </div>
      )}

      {view === "SQL" ? (
        <section className="min-h-[720px] overflow-visible lg:h-[calc(100vh-205px)] lg:min-h-105 lg:overflow-hidden">
          <SqlWorkspace key={id} connectionId={id} />
        </section>
      ) : workspace.error ? (
        <section className="grid min-h-105 place-items-center px-4 py-8">
          <div className="max-w-md text-center">
            <h2 className="text-section-title font-semibold text-text-primary">Couldn&apos;t load this database</h2>
            <p className="mt-2 text-small leading-6 text-text-secondary">{workspace.error}</p>
            <button type="button" onClick={handleRefresh} className="mt-5 inline-flex h-control items-center gap-2 rounded-control border border-border px-4 text-small font-semibold text-text-primary">
              <RefreshCw className="size-4" aria-hidden="true" /> Retry
            </button>
          </div>
        </section>
      ) : !workspace.loadingSchemas && workspace.selectedSchema && workspace.tables.length === 0 ? (
        <section className="grid min-h-105 place-items-center px-4 py-8">
          <div className="max-w-md text-center">
            <span className="mx-auto mb-4 grid size-12 place-items-center rounded-control border border-border bg-surface text-primary"><Database className="size-5" /></span>
            <h2 className="text-section-title font-semibold text-text-primary">No tables in this schema</h2>
            <p className="mt-2 text-small text-text-secondary">The selected schema contains no tables or views.</p>
          </div>
        </section>
      ) : (
        <section className="relative h-[calc(100vh-225px)] min-h-105 overflow-hidden lg:h-[calc(100vh-205px)]">
          {view === "Tables" ? (
            <div className="flex h-full min-h-0 flex-col lg:flex-row">
              <TablesExplorer
                tables={filteredTables}
                selectedTable={workspace.selectedTable}
                onSelect={workspace.setSelectedTable}
              />
              <div className="min-w-0 flex-1 overflow-y-auto bg-background p-4 sm:p-6">
                {!workspace.selectedTable && (
                  <div className="grid min-h-48 place-items-center text-center text-small text-text-muted">Select a table to inspect it across workspace views.</div>
                )}
              </div>
            </div>
          ) : (
            <div className="relative h-full min-h-0 w-full overflow-hidden">
              {workspace.loadingMetadata && (
                <div className="pointer-events-none absolute z-10 ml-4 mt-4 rounded-control border border-border bg-surface px-3 py-2 text-caption text-text-secondary shadow-panel">Loading table metadata...</div>
              )}
              <Suspense fallback={<div className="grid h-full place-items-center text-small text-text-muted">Loading schema diagram...</div>}>
              <SchemaDiagram
                tables={filteredTables}
                metadata={workspace.metadata}
                metadataErrors={workspace.metadataErrors}
                selectedTable={workspace.selectedTable}
                onSelectTable={workspace.setSelectedTable}
                search={search}
                resetKey={resetKey}
                onResetLayout={() => setResetKey((current) => current + 1)}
              />
              </Suspense>
            </div>
          )}

          {workspace.selectedTable && (
            <TableInspector
              key={`${workspace.selectedSchema}:${workspace.selectedTable}`}
              tableName={workspace.selectedTable}
              schema={workspace.selectedSchema}
              tab={workspace.inspectorTab}
              onTabChange={workspace.setInspectorTab}
              data={workspace.inspectorData}
              onLoadTab={workspace.loadInspectorTab}
              onRefreshTab={workspace.refreshInspectorTab}
              onClose={workspace.closeTableInspector}
              refreshingTab={workspace.inspectorData[workspace.inspectorTab]?.status === "loading"}
            />
          )}
        </section>
      )}
    </main>
  );
};

export default DatabaseWorkspace;
