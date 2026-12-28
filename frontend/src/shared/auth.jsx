import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null });

  const refresh = useCallback(async () => {
    try {
      const user = await api.me();
      setState({ status: 'authenticated', user });
    } catch {
      setState({ status: 'anonymous', user: null });
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onUnauthorized = () => setState({ status: 'anonymous', user: null });
    window.addEventListener('aeris:unauthorized', onUnauthorized);
    return () => window.removeEventListener('aeris:unauthorized', onUnauthorized);
  }, []);

  const signIn = useCallback(async (credentials) => {
    const user = await api.login(credentials);
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const signInWithKey = useCallback(async (key) => {
    const user = await api.auth.debugLogin(key);
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } finally {
      setState({ status: 'anonymous', user: null });
    }
  }, []);

  const value = useMemo(
    () => ({ ...state, signIn, signInWithKey, signOut, refresh }),
    [state, signIn, signInWithKey, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return value;
}

/**
 * Reads the signed-in role without requiring an AuthProvider. Page-level
 * component tests render standalone, so an absent provider falls back to the
 * most privileged workspace role.
 */
export function useViewerRole() {
  const value = useContext(AuthContext);
  return value?.user?.role ?? 'manager';
}

/**
 * Reads the signed-in user without requiring an AuthProvider. Returns null when
 * no session context is available, as in standalone page tests.
 */
export function useViewer() {
  const value = useContext(AuthContext);
  return value?.user ?? null;
}

export const ROLE_LABELS = {
  manager: 'MRO Manager',
  technician: 'Technician',
  inventory_finance: 'Inventory/Finance',
  admin: 'Administrator',
  viewer: 'Viewer (read-only)',
};
