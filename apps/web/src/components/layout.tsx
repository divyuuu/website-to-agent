import { Globe, History, KeyRound, LogOut, Menu, Plug, ScrollText, WandSparkles, Workflow, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import type { Role } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import { cn } from "../lib/utils.js";
import { Button } from "./ui/button.js";

const NAV: { to: string; label: string; icon: typeof Menu; role: Role }[] = [
  { to: "/setup", label: "New workflow", icon: WandSparkles, role: "operator" },
  { to: "/workflows", label: "Workflows", icon: Workflow, role: "viewer" },
  { to: "/websites", label: "Websites", icon: Globe, role: "viewer" },
  { to: "/runs", label: "Run history", icon: History, role: "viewer" },
  { to: "/connect", label: "Connect an agent", icon: Plug, role: "viewer" },
  { to: "/keys", label: "API keys", icon: KeyRound, role: "owner" },
  { to: "/audit", label: "Audit log", icon: ScrollText, role: "viewer" },
];

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span aria-hidden className="size-7 shrink-0 rounded-full bg-[conic-gradient(from_200deg,#0a84ff,#bf5af2,#30d158,#0a84ff)]" />
      <span className="font-bold tracking-tight">website-to-agent</span>
    </div>
  );
}

export function Layout() {
  const { me, can, signOut } = useSession();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstRender = useRef(true);

  // After a client-side navigation, close the menu and move focus to the new page.
  useEffect(() => {
    setOpen(false);
    if (firstRender.current) firstRender.current = false;
    else main.current?.focus();
  }, [pathname]);

  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="sr-only z-50 rounded-control bg-accent px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
        Skip to content
      </a>
      <header className="border-b border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between px-4 py-3 lg:px-5 lg:py-6">
          <Brand />
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="nav"
            onClick={() => setOpen(!open)}
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </Button>
        </div>
        <div id="nav" className={cn("px-3 pb-4 lg:flex lg:flex-1 lg:flex-col", !open && "hidden")}>
          <nav aria-label="Main">
            <ul className="grid gap-1">
              {NAV.filter((item) => can(item.role)).map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    className={({ isActive }) =>
                      cn(
                        "flex min-h-10 items-center gap-3 rounded-control px-3 text-sm font-medium text-muted hover:bg-raised hover:text-text",
                        isActive && "bg-raised text-text"
                      )
                    }
                  >
                    <Icon className="size-4.5 shrink-0" aria-hidden />
                    {label}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-4 border-t border-line px-3 pt-4 lg:mt-auto">
            <p className="truncate text-sm font-medium" title={me.tenantId}>
              {me.tenantId}
            </p>
            <p className="truncate text-[13px] text-dim">
              {me.keyName ?? "Key"} · {me.role}
            </p>
            <Button variant="ghost" size="sm" className="mt-2 -ml-3" onClick={signOut}>
              <LogOut className="size-4" aria-hidden />
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="mx-auto w-full max-w-5xl min-w-0 px-4 py-6 outline-none sm:px-8 sm:py-10">
        <Outlet />
      </main>
    </div>
  );
}
