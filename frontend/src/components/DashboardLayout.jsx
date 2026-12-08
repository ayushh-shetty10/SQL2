import { useState } from "react";
import { Database, DatabaseZap, LayoutDashboard, LogOut, Menu, SquareTerminal, X } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

const navigation = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
  { label: "View Databases", to: "/databases", icon: DatabaseZap },
  { label: "SQL Studio", to: "/sql-studio", icon: SquareTerminal },
  { label: "Connect Database", to: "/connect-database", icon: Database },
];

const SidebarContent = ({ onNavigate, signingOut, onSignOut }) => {
  const { user } = useAuth();

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center gap-3 border-b border-divider px-5">
        <span className="grid size-9 place-items-center rounded-control border border-border bg-surface-raised font-mono text-xs font-semibold text-primary">SQL</span>
        <div className="min-w-0">
          <p className="truncate text-small font-semibold text-text-primary">SQL Analyzer</p>
          <p className="font-mono text-caption text-text-muted">Index Advisor</p>
        </div>
      </div>

      <nav className="grid gap-1 px-3 py-5" aria-label="Primary navigation">
        {navigation.map(({ label, to, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            onClick={onNavigate}
            className={({ isActive }) =>
              `flex h-11 items-center gap-3 rounded-control px-3 text-small font-medium transition-colors ${
                isActive
                  ? "border border-border bg-accent text-accent-foreground"
                  : "border border-transparent text-text-secondary hover:bg-surface-raised hover:text-text-primary"
              }`
            }
          >
            <Icon className="size-4.5 shrink-0" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto border-t border-divider p-3">
        <div className="mb-2 px-2 py-2">
          <p className="truncate text-small font-medium text-text-primary">{user?.username}</p>
          <p className="truncate text-caption text-text-muted">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="flex h-11 w-full items-center gap-3 rounded-control px-3 text-small font-medium text-text-secondary hover:bg-surface-raised hover:text-text-primary disabled:opacity-60"
        >
          <LogOut className="size-4.5" aria-hidden="true" />
          {signingOut ? "Signing out..." : "Sign out"}
        </button>
      </div>
    </div>
  );
};

const DashboardLayout = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { signOut } = useAuth();
  const navigate = useNavigate();

  const handleSignOut = async () => {
    setSigningOut(true);
    await signOut();
    setSigningOut(false);
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-background text-text-primary lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="hidden border-r border-divider bg-surface lg:sticky lg:top-0 lg:h-screen lg:block">
        <SidebarContent signingOut={signingOut} onSignOut={handleSignOut} />
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-divider bg-background/95 px-4 backdrop-blur sm:px-6 lg:hidden">
          <button
            type="button"
            className="inline-flex size-11 items-center justify-center rounded-control border border-border bg-surface text-text-secondary"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="size-5" aria-hidden="true" />
          </button>
          <span className="text-small font-semibold text-text-primary">SQL Analyzer</span>
          <span className="w-11" aria-hidden="true" />
        </header>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <button
              type="button"
              className="absolute inset-0 bg-black/70"
              onClick={() => setMobileOpen(false)}
              aria-label="Close navigation"
            />
            <aside className="relative h-full w-70 max-w-[85vw] border-r border-divider bg-surface shadow-popover">
              <button
                type="button"
                className="absolute right-3 top-3 z-10 inline-flex size-11 items-center justify-center rounded-control text-text-muted hover:bg-surface-raised hover:text-text-primary"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
              <SidebarContent
                signingOut={signingOut}
                onSignOut={handleSignOut}
                onNavigate={() => setMobileOpen(false)}
              />
            </aside>
          </div>
        )}

        <Outlet />
      </div>
    </div>
  );
};

export default DashboardLayout;
