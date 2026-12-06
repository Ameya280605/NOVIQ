import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth-context";

const navigation = [
  { to: "/dashboard", label: "Overview", mark: "OV" },
  { to: "/projects", label: "Projects", mark: "PR" },
  { to: "/tasks", label: "Tasks", mark: "TK" },
  { to: "/documents", label: "Documents", mark: "DC" },
  { to: "/assistant", label: "AI assistant", mark: "AI" },
];

export function AppShell() {
  const { user, signOut } = useAuth();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink className="brand" to="/dashboard" aria-label="NOVIQ home">
          <span className="brand-mark">N</span>
          <span>
            <strong>NOVIQ</strong>
            <small>Project workspace</small>
          </span>
        </NavLink>

        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {navigation.map((item) => (
            <NavLink
              className={({ isActive }) =>
                `nav-link${isActive ? " nav-link-active" : ""}`
              }
              key={item.to}
              to={item.to}
            >
              <span className="nav-mark" aria-hidden="true">{item.mark}</span>
              <span>{item.label}</span>
              {item.to === "/assistant" && <span className="nav-new">RAG</span>}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="profile-chip">
            <span className="avatar">{user?.name.slice(0, 1).toUpperCase()}</span>
            <span className="profile-copy">
              <strong>{user?.name}</strong>
              <small>{user?.role}</small>
            </span>
          </div>
          <button className="signout-button" onClick={signOut} type="button">
            Sign out
          </button>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <span className="topbar-kicker">NOVIQ / workspace</span>
          <div className="topbar-right">
            <span className="online-dot" />
            <span>Workspace ready</span>
          </div>
        </header>
        <main className="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
