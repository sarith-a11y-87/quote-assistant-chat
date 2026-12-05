import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { login as apiLogin, logout as apiLogout, type CurrentUser } from "@/api/auth";
import { clearSessionId } from "@/api/assistant";

interface AuthState {
  user: CurrentUser | null;
  /** Message shown on the sign-in page, e.g. after the session expired. */
  notice: string | null;
  signIn: (username: string, password: string) => Promise<void>;
  signOut: (notice?: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({
  initialUser,
  children,
}: {
  initialUser: CurrentUser | null;
  children: ReactNode;
}) {
  const [user, setUser] = useState<CurrentUser | null>(initialUser);
  const [notice, setNotice] = useState<string | null>(null);

  const signIn = useCallback(async (username: string, password: string) => {
    const u = await apiLogin(username, password);
    setNotice(null);
    setUser(u);
  }, []);

  const signOut = useCallback(async (message?: string) => {
    await apiLogout();
    clearSessionId(); // next sign-in starts a fresh quote
    setNotice(message ?? null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, notice, signIn, signOut }), [user, notice, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = (): AuthState => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
};
