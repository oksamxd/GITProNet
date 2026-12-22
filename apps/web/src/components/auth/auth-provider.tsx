'use client';

import * as React from 'react';
import { type AuthenticatedUserResponse } from '@gitpronet/types';
import { fetchCurrentSession, logoutSession, switchActiveCountry } from '@/lib/auth-client';

interface AuthContextValue {
  loading: boolean;
  user: AuthenticatedUserResponse | null;
  error: string | null;
  refreshSession: () => Promise<void>;
  switchCountry: (countryId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [loading, setLoading] = React.useState(true);
  const [user, setUser] = React.useState<AuthenticatedUserResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const refreshSession = React.useCallback(async () => {
    setLoading(true);
    try {
      const session = await fetchCurrentSession();
      setUser(session);
      setError(null);
    } catch (err) {
      setUser(null);
      setError(err instanceof Error ? err.message : 'Unable to check authentication session');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const switchCountry = React.useCallback(
    async (countryId: string) => {
      await switchActiveCountry(countryId);
      await refreshSession();
    },
    [refreshSession],
  );

  const logout = React.useCallback(async () => {
    const res = await logoutSession();
    setUser(null);
    if (res.endSessionUrl) {
      window.location.href = res.endSessionUrl;
    } else {
      window.location.href = '/login';
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        user,
        error,
        refreshSession,
        switchCountry,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
