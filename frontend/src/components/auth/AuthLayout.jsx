import { Link } from "react-router-dom";

const AuthLayout = ({ children, eyebrow, title, description, mode }) => (
  <div className="auth-page min-h-screen bg-background text-text-primary">
    <header className="page-container flex h-16 items-center justify-between border-b border-divider">
      <Link to="/login" className="flex items-center gap-3 no-underline" aria-label="SQL Performance Analyzer home">
        <span className="grid size-9 place-items-center rounded-control border border-border bg-surface font-mono text-xs font-semibold text-primary">
          SQL
        </span>
        <span className="text-sm font-semibold tracking-normal text-text-primary">SQL Analyzer</span>
      </Link>
      <span className="font-mono text-caption uppercase text-text-muted">Secure workspace</span>
    </header>

    <main className="page-container auth-main mx-auto grid max-w-3xl grid-cols-1 items-start gap-6 py-5 sm:gap-8 sm:py-8 lg:max-w-app lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.82fr)] lg:items-center lg:gap-16">
      <section className="auth-copy order-2 min-w-0 max-w-xl lg:order-1">
        <p className="mb-4 font-mono text-caption uppercase text-primary">{eyebrow}</p>
        <h1 className="mb-4 max-w-lg text-2xl font-semibold leading-tight tracking-normal text-text-primary sm:text-3xl lg:text-4xl">
          {title}
        </h1>
        <p className="max-w-lg text-body leading-7 text-text-secondary">{description}</p>
        <div className="query-sample mt-8 hidden rounded-panel border border-border bg-surface-raised p-5 shadow-panel lg:block" aria-label="Example SQL analysis command">
          <div className="mb-4 flex items-center justify-between gap-4 border-b border-divider pb-3">
            <span className="font-mono text-caption uppercase text-text-muted">Query workspace</span>
            <span className="flex items-center gap-2 font-mono text-caption text-text-secondary">
              <span className="size-1.5 rounded-full bg-success" /> PostgreSQL
            </span>
          </div>
          <pre className="overflow-x-auto font-mono text-small leading-6 text-text-secondary"><code><span className="text-info">EXPLAIN</span> (ANALYZE, BUFFERS){"\n"}<span className="text-primary">SELECT</span> customer_id, <span className="text-primary">COUNT</span>(*)&nbsp;{"\n"}<span className="text-primary">FROM</span> orders{"\n"}<span className="text-primary">GROUP BY</span> customer_id;</code></pre>
          <div className="mt-4 flex items-center gap-2 border-t border-divider pt-3 font-mono text-caption text-text-muted">
            <span className="text-success">●</span> Query plan · Index review · Benchmark
          </div>
        </div>
      </section>

      <section className="auth-panel order-1 min-w-0 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6 lg:order-2 lg:p-8">
        <div className="mb-6">
          <p className="mb-2 font-mono text-caption uppercase text-text-muted">{mode === "register" ? "Create account" : "Account access"}</p>
          <h2 className="text-section-title font-semibold text-text-primary">{mode === "register" ? "Create your workspace" : "Sign in to SQL Analyzer"}</h2>
        </div>
        {children}
      </section>
    </main>

    <footer className="page-container pb-6 text-center font-mono text-caption text-text-muted">
      SQL PERFORMANCE ANALYZER <span className="mx-2 text-border">/</span> PRIVATE BY DESIGN
    </footer>
  </div>
);

export default AuthLayout;
