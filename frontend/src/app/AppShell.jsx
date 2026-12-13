import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

import { ROLE_LABELS, useAuth } from '../shared/auth.jsx';
import ThemeToggle from '../shared/ThemeToggle.jsx';
import { useHealth } from '../shared/useHealth.js';
import { canSeeAdministration, canSeeDashboard, groupsForRole } from './navigation.js';

const BREADCRUMBS = {
  '/': 'Dashboard',
  '/my-tasks': 'Maintenance / My Tasks',
  '/work-orders': 'Maintenance / Work Orders',
  '/scheduling': 'Maintenance / Scheduling',
  '/clients': 'Management / Clients & Aircraft',
  '/resources': 'Management / Resources',
  '/inventory': 'Management / Inventory',
  '/finance': 'Finance & Insights / Finance',
  '/reports': 'Finance & Insights / Reports',
  '/administration': 'Administration',
};

export default function AppShell() {
  const location = useLocation();
  const health = useHealth();
  const auth = useAuth();
  const [openGroup, setOpenGroup] = useState('Maintenance');

  const role = auth.user?.role ?? 'manager';
  const groups = groupsForRole(role);
  const dashboardVisible = canSeeDashboard(role);
  const administrationVisible = canSeeAdministration(role);

  useEffect(() => {
    const match = groups.find((group) =>
      group.items.some((item) => location.pathname.startsWith(item.to)),
    );
    if (match) {
      setOpenGroup(match.label);
    }
  }, [location.pathname, groups]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            A
          </span>
          <div>
            <div className="brand-name">AERIS</div>
            <div className="brand-sub u-micro">MRO Management</div>
          </div>
        </div>

        <nav className="nav">
          {dashboardVisible ? (
            <NavLink end to="/" className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}>
              Dashboard
            </NavLink>
          ) : null}

          {groups.map((group) => {
            const isOpen = openGroup === group.label;
            return (
              <div className="nav-group" key={group.label}>
                <button
                  type="button"
                  className={`nav-group-label ${isOpen ? 'is-open' : ''}`.trim()}
                  onClick={() => setOpenGroup(isOpen ? null : group.label)}
                  aria-expanded={isOpen}
                >
                  <span>{group.label}</span>
                  <span className="chevron" aria-hidden="true">
                    {isOpen ? '−' : '+'}
                  </span>
                </button>
                {isOpen ? (
                  <div className="nav-items">
                    {group.items.map((item) => (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
                      >
                        {item.label}
                      </NavLink>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}

          <div className="nav-group nav-bottom">
            {administrationVisible ? (
              <NavLink
                to="/administration"
                className={({ isActive }) => `nav-link ${isActive ? 'is-active' : ''}`}
              >
                Administration
              </NavLink>
            ) : null}
          </div>
        </nav>

        <div className="sidebar-foot">
          <div className="user-name">{auth.user?.name ?? 'Not signed in'}</div>
          <div className="user-role u-micro">
            {auth.user ? ROLE_LABELS[auth.user.role] : 'Guest preview'}
          </div>
          {auth.user ? (
            <button type="button" className="sidebar-auth" onClick={auth.signOut}>
              Sign out
            </button>
          ) : (
            <Link to="/login" className="sidebar-auth">
              Sign in
            </Link>
          )}
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-crumb">{BREADCRUMBS[location.pathname] ?? 'AERIS'}</div>
          <div className="topbar-right">
            <ThemeToggle />
            <span className={`api-chip api-${health.status}`}>
              <span className="api-dot" aria-hidden="true" />
              {health.status === 'online'
                ? `API online · ${health.database}`
                : health.status === 'offline'
                  ? 'API offline'
                  : 'Checking API'}
            </span>
            <span className="topbar-date u-mono">14 Dec 2026</span>
          </div>
        </header>

        <main className="workspace">
          <div className="page-transition" key={location.pathname}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
