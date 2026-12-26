import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';

import { ROLE_LABELS, useAuth } from '../shared/auth.jsx';
import BrandMark from '../shared/BrandMark.jsx';
import NotificationBell from '../shared/NotificationBell.jsx';
import ThemeToggle from '../shared/ThemeToggle.jsx';
import { useHealth } from '../shared/useHealth.js';
import { canSeeAdministration, canSeeDashboard, groupsForRole } from './navigation.js';

const BREADCRUMBS = {
  '/': 'Dashboard',
  '/queue': 'Maintenance / Queue',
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

function topbarCrumb(pathname) {
  if (BREADCRUMBS[pathname]) {
    return BREADCRUMBS[pathname];
  }
  const match = Object.entries(BREADCRUMBS)
    .filter(([path]) => path !== '/' && pathname.startsWith(path))
    .sort((left, right) => right[0].length - left[0].length)[0];
  return match?.[1] ?? 'AERIS';
}

function todayLabel() {
  return new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function AppShell() {
  const location = useLocation();
  const health = useHealth();
  const auth = useAuth();
  const [openGroup, setOpenGroup] = useState('Maintenance');
  const [sidebarOpen, setSidebarOpen] = useState(
    () => localStorage.getItem('aeris.sidebar') !== 'collapsed',
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const closeButtonRef = useRef(null);

  const toggleSidebar = () => {
    setSidebarOpen((open) => {
      localStorage.setItem('aeris.sidebar', open ? 'collapsed' : 'open');
      return !open;
    });
  };

  const closeMobileNav = (restoreFocus = false) => {
    setMobileNavOpen(false);
    if (restoreFocus) {
      menuButtonRef.current?.focus();
    }
  };

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.key]);

  useEffect(() => {
    if (!mobileNavOpen) {
      return undefined;
    }
    document.body.classList.add('nav-open');
    closeButtonRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeMobileNav(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.classList.remove('nav-open');
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileNavOpen]);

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
    <div
      className={`shell ${sidebarOpen ? '' : 'is-sidebar-collapsed'} ${
        mobileNavOpen ? 'is-mobile-nav-open' : ''
      }`
        .replace(/\s+/g, ' ')
        .trim()}
    >
      {sidebarOpen ? null : (
        <button
          type="button"
          className="sidebar-hover"
          onClick={toggleSidebar}
          aria-label="Show menu"
        />
      )}
      {mobileNavOpen ? (
        <div
          className="sidebar-backdrop"
          role="presentation"
          onClick={() => closeMobileNav(true)}
        />
      ) : null}
      <aside id="app-sidebar" className="sidebar">
        <div className="brand">
          <BrandMark />
          <div>
            <div className="brand-name">AERIS</div>
            <div className="brand-sub u-micro">MRO Management</div>
          </div>
          <button
            type="button"
            className="sidebar-collapse"
            onClick={toggleSidebar}
            aria-label="Hide menu"
            aria-expanded={sidebarOpen}
          >
            ‹
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar-close"
            onClick={() => closeMobileNav(true)}
            aria-label="Close menu"
          >
            ×
          </button>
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
                  <div className="nav-items is-open">
                    <div className="nav-items-inner">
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
                  </div>
                ) : (
                  <div className="nav-items">
                    <div className="nav-items-inner">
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
                  </div>
                )}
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
          {auth.user ? (
            <Link to="/account" className="user-name">
              {auth.user.name}
            </Link>
          ) : (
            <div className="user-name">Not signed in</div>
          )}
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
          <div className="topbar-left">
            <button
              ref={menuButtonRef}
              type="button"
              className="topbar-menu"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open menu"
              aria-controls="app-sidebar"
              aria-expanded={mobileNavOpen}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <path
                  d="M4 7h16M4 12h16M4 17h16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <div className="topbar-crumb">{topbarCrumb(location.pathname)}</div>
          </div>
          <div className="topbar-right">
            <NotificationBell />
            <ThemeToggle />
            <span className={`api-chip api-${health.status}`}>
              <span className="api-dot" aria-hidden="true" />
              {health.status === 'online'
                ? `API online · ${health.database}`
                : health.status === 'offline'
                  ? 'API offline'
                  : 'Checking API'}
            </span>
            <span className="topbar-date u-mono">{todayLabel()}</span>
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
