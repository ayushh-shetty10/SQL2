import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

const Workspace = () => {
  const { user, signOut } = useAuth();
  const [signingOut, setSigningOut] = useState(false);
  const navigate = useNavigate();

  const handleSignOut = async () => {
    setSigningOut(true);
    const completed = await signOut();
    navigate("/login", {
      replace: true,
      state: completed ? undefined : { notice: "Sign-out could not be confirmed. Check your connection and sign in again." },
    });
  };

  return (
    <div className="min-h-screen bg-background text-text-primary">
      <header className="border-b border-divider bg-surface">
        <div className="page-container flex min-h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-control border border-border bg-surface-raised font-mono text-xs font-semibold text-primary">SQL</span>
            <div>
              <p className="text-small font-semibold text-text-primary">SQL Analyzer</p>
              <p className="font-mono text-caption text-text-muted">Performance &amp; Index Advisor</p>
            </div>
          </div>
          <button
            type="button"
            className="h-control-sm rounded-control border border-border px-3 text-small font-medium text-text-secondary hover:border-text-muted hover:text-text-primary disabled:opacity-60"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </header>

      <main className="page-container py-section">
        <section className="max-w-3xl rounded-panel border border-border bg-surface p-6 shadow-panel sm:p-8">
          <p className="mb-3 flex items-center gap-2 font-mono text-caption uppercase text-success">
            <span className="size-1.5 rounded-full bg-success" /> Authenticated session
          </p>
          <h1 className="mb-2 text-page-title font-semibold text-text-primary">Welcome, {user?.username}</h1>
          <p className="text-small text-text-secondary">Your private SQL analysis workspace is ready.</p>
          <div className="mt-6 grid gap-3 border-t border-divider pt-5 sm:grid-cols-2">
            <div>
              <p className="mb-1 font-mono text-caption uppercase text-text-muted">Signed in as</p>
              <p className="break-all text-small text-text-primary">{user?.email}</p>
            </div>
            <div>
              <p className="mb-1 font-mono text-caption uppercase text-text-muted">Session</p>
              <p className="text-small text-text-secondary">Verified with your secure browser cookie</p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

export default Workspace;
