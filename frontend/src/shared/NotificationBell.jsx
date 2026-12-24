import { useCallback, useEffect, useRef, useState } from 'react';

import { api } from './api.js';
import { useAuth } from './auth.jsx';

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" focusable="false">
      <path
        d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10.3 21a2 2 0 0 0 3.4 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatWhen(value) {
  if (!value) {
    return '';
  }
  return new Date(value).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Matches the --dur-2 token used by the panel's close animation.
const PANEL_ANIMATION_MS = 240;

export default function NotificationBell() {
  const { user, refresh } = useAuth();
  const [open, setOpen] = useState(false);
  const [panelMounted, setPanelMounted] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState(null);
  const wrapRef = useRef(null);
  const mountedRef = useRef(true);
  const closeTimerRef = useRef(null);

  const closePanel = useCallback(() => {
    setOpen(false);
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setPanelMounted(false);
    }, PANEL_ANIMATION_MS);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const load = useCallback(
    async ({ refreshRole = false } = {}) => {
      try {
        const data = await api.notifications.list();
        if (!mountedRef.current) {
          return;
        }
        setItems(data?.items ?? []);
        setUnreadCount(data?.unreadCount ?? 0);
        setError(null);
      } catch (failure) {
        if (mountedRef.current) {
          setError(failure.message);
        }
      }
      if (refreshRole && typeof refresh === 'function') {
        try {
          await refresh();
        } catch {
          // Role refresh is best-effort; the notification panel stays usable.
        }
      }
    },
    [refresh],
  );

  useEffect(() => {
    if (!user) {
      return undefined;
    }
    load();
    const timer = setInterval(() => load(), 30_000);
    return () => clearInterval(timer);
  }, [user, load]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        closePanel();
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        closePanel();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, closePanel]);

  if (!user) {
    return null;
  }

  const openPanel = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setPanelMounted(true);
    setOpen(true);
    load({ refreshRole: true });
  };

  const toggle = () => {
    if (open) {
      closePanel();
      return;
    }
    openPanel();
  };

  const markRead = async (item) => {
    if (item.readAt) {
      return;
    }
    try {
      const updated = await api.notifications.read(item.id);
      if (!mountedRef.current) {
        return;
      }
      setItems((current) =>
        current.map((row) => (row.id === item.id ? updated : row)),
      );
      setUnreadCount((count) => Math.max(0, count - 1));
      setError(null);
      if (typeof refresh === 'function') {
        try {
          await refresh();
        } catch {
          // Role refresh is best-effort; the notification stays marked read.
        }
      }
    } catch (failure) {
      if (mountedRef.current) {
        setError(failure.message);
      }
    }
  };

  const markAllRead = async () => {
    try {
      await api.notifications.readAll();
      if (!mountedRef.current) {
        return;
      }
      const now = new Date().toISOString();
      setItems((current) =>
        current.map((row) => (row.readAt ? row : { ...row, readAt: now })),
      );
      setUnreadCount(0);
      setError(null);
    } catch (failure) {
      if (mountedRef.current) {
        setError(failure.message);
      }
    }
  };

  const badge = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div className="notif-wrap" ref={wrapRef}>
      <button
        type="button"
        className="notif-button"
        onClick={toggle}
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <BellIcon />
        {unreadCount > 0 ? <span className="notif-badge">{badge}</span> : null}
      </button>
      {(open || panelMounted) && user ? (
        <div
          className={`notif-panel ${open ? '' : 'is-closing'}`.trim()}
          role="region"
          aria-label="Notifications"
        >
          <div className="notif-head">
            <strong>Notifications</strong>
            {unreadCount > 0 ? (
              <button type="button" className="link-button" onClick={markAllRead}>
                Mark all read
              </button>
            ) : null}
          </div>
          {error ? <p className="form-error notif-error">{error}</p> : null}
          {items.length === 0 ? (
            <p className="notif-empty">No notifications yet.</p>
          ) : (
            <div className="notif-list">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`notif-item ${item.readAt ? '' : 'is-unread'}`.trim()}
                  onClick={() => markRead(item)}
                >
                  <span className="notif-dot" aria-hidden="true" />
                  <span className="notif-copy">
                    <strong>{item.title}</strong>
                    <span className="notif-body">{item.body}</span>
                    <time className="notif-time" dateTime={item.createdAt}>
                      {formatWhen(item.createdAt)}
                    </time>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
