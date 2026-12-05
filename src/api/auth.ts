import { jwtDecode } from "jwt-decode";
import { clearAccessToken, getAccessToken, http, setAccessToken } from "./http";

// The chat site calls the dev backend for these three endpoints ONLY.
const LOGIN_URL = "/api/auth/login";
const REFRESH_URL = "/api/auth/refresh";
const LOGOUT_URL = "/api/auth/logout";

const VERTICAL = (import.meta.env.VITE_APP_VERTICAL || "blinds").trim();

export interface LoginResponse {
  accessToken: string;
  user: {
    id: string;
    email: string;
    username: string;
    firstName: string;
    lastName: string;
    roles: string[];
  };
}

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  email?: string;
}

interface TokenClaims {
  exp?: number;
  sub?: string;
  preferred_username?: string;
  given_name?: string;
  family_name?: string;
  name?: string;
  email?: string;
}

export class SessionExpiredError extends Error {
  constructor() {
    super("Your sign-in has expired. Please sign in again.");
    this.name = "SessionExpiredError";
  }
}

/** Read who is signed in from the access token (display only; the API checks the token). */
export const userFromToken = (token: string | null): CurrentUser | null => {
  if (!token) return null;
  try {
    const c = jwtDecode<TokenClaims>(token);
    const fullName = [c.given_name, c.family_name].filter(Boolean).join(" ");
    return {
      id: c.sub ?? "",
      username: c.preferred_username ?? "",
      displayName: fullName || c.name || c.preferred_username || "User",
      email: c.email,
    };
  } catch {
    return null;
  }
};

/** Seconds until the current access token expires (0 if none or unreadable). */
const secondsLeft = (token: string | null): number => {
  if (!token) return 0;
  try {
    const { exp } = jwtDecode<TokenClaims>(token);
    return exp ? exp - Math.floor(Date.now() / 1000) : 0;
  } catch {
    return 0;
  }
};

/** POST /api/auth/login — same body as the ERP login page. */
export const login = async (username: string, password: string): Promise<CurrentUser> => {
  const { data } = await http.post<LoginResponse>(LOGIN_URL, {
    username,
    password,
    vertical: VERTICAL,
  });
  if (!data?.accessToken) throw new Error("The server did not return an access token.");
  setAccessToken(data.accessToken);

  const fromToken = userFromToken(data.accessToken);
  const u = data.user;
  return {
    id: u?.id || fromToken?.id || "",
    username: u?.username || fromToken?.username || username,
    displayName:
      [u?.firstName, u?.lastName].filter(Boolean).join(" ") || fromToken?.displayName || username,
    email: u?.email || fromToken?.email,
  };
};

/** POST /api/auth/refresh?vertical=... — uses the HttpOnly refresh cookie. */
let refreshing: Promise<boolean> | null = null;
export const refreshAccessToken = (): Promise<boolean> => {
  // If several callers need a refresh at once, they share one request
  if (!refreshing) {
    refreshing = http
      .post<{ accessToken: string }>(`${REFRESH_URL}?vertical=${encodeURIComponent(VERTICAL)}`, {})
      .then(({ data }) => {
        if (!data?.accessToken) throw new Error("no token");
        setAccessToken(data.accessToken);
        return true;
      })
      .catch(() => {
        clearAccessToken();
        return false;
      })
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
};

/**
 * Return a token that is valid for at least `minSeconds` more seconds,
 * refreshing first if needed. Called before every chat message, because
 * n8n (not this site) makes the API calls and can't refresh the token itself.
 */
export const ensureFreshToken = async (minSeconds = 60): Promise<string> => {
  if (secondsLeft(getAccessToken()) > minSeconds) return getAccessToken()!;
  const ok = await refreshAccessToken();
  const token = getAccessToken();
  if (!ok || !token) throw new SessionExpiredError();
  return token;
};

/** DELETE /api/auth/logout, then forget the token whatever the result. */
export const logout = async (): Promise<void> => {
  const token = getAccessToken();
  try {
    await http.delete(LOGOUT_URL, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    // Signing out locally still happens below
  } finally {
    clearAccessToken();
  }
};

/** Readable message from a failed login (shows the API's own message when it has one). */
export const loginErrorMessage = (err: unknown): string => {
  const e = err as { response?: { status?: number; data?: unknown }; message?: string };
  const d = e?.response?.data as Record<string, unknown> | string | undefined;
  if (d && typeof d === "object") {
    const m = (d.message || d.detail || d.error) as string | undefined;
    if (m) return m;
  }
  if (typeof d === "string" && d.trim() && d.length < 200) return d;
  if (e?.response?.status === 401) return "Incorrect username or password.";
  if (!e?.response) return "Can't reach the sign-in service. Check your connection and try again.";
  return "Sign-in failed. Please try again.";
};
