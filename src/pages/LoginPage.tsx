import { useState, type FormEvent } from "react";
import { useAuth } from "@/auth/AuthContext";
import { loginErrorMessage } from "@/api/auth";

export default function LoginPage() {
  const { signIn, notice } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});

  const validate = () => {
    const errs: { username?: string; password?: string } = {};
    if (!username.trim()) errs.username = "Username is required.";
    // Same rule as the ERP login page
    else if (!/^[a-z0-9]+$/.test(username)) errs.username = "Use lowercase letters and numbers only.";
    if (!password) errs.password = "Password is required.";
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      await signIn(username, password);
    } catch (err) {
      setError(loginErrorMessage(err));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-full flex flex-col items-center justify-center px-4 py-10">
      <img src="/images/shadesMatrixFullLogo.png" alt="Shades Matrix" className="h-14 w-auto mb-6" />

      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm bg-white border border-gray-200 rounded-2xl shadow-sm p-6 space-y-4"
        noValidate
      >
        <div>
          <h1 className="text-lg font-semibold">Quote Assistant</h1>
          <p className="text-sm text-gray-500">Sign in with your ERP account.</p>
        </div>

        {notice && (
          <p className="text-sm rounded-lg bg-amber-50 border border-amber-200 text-amber-800 px-3 py-2">{notice}</p>
        )}
        {error && (
          <p role="alert" className="text-sm rounded-lg bg-red-50 border border-red-200 text-red-700 px-3 py-2">
            {error}
          </p>
        )}

        <div>
          <label htmlFor="username" className="block text-sm font-medium mb-1">
            Username
          </label>
          <input
            id="username"
            autoComplete="username"
            autoFocus
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setFieldErrors((p) => ({ ...p, username: undefined }));
            }}
            className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200 ${
              fieldErrors.username ? "border-red-400" : "border-gray-300"
            }`}
            placeholder="Enter your username"
          />
          {fieldErrors.username && <p className="text-xs text-red-600 mt-1">{fieldErrors.username}</p>}
        </div>

        <div>
          <label htmlFor="password" className="block text-sm font-medium mb-1">
            Password
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFieldErrors((p) => ({ ...p, password: undefined }));
              }}
              className={`w-full rounded-lg border px-3 py-2 pr-16 text-sm outline-none focus:ring-2 focus:ring-blue-200 ${
                fieldErrors.password ? "border-red-400" : "border-gray-300"
              }`}
              placeholder="Enter your password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-gray-500 hover:text-gray-800 px-2 py-1"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          {fieldErrors.password && <p className="text-xs text-red-600 mt-1">{fieldErrors.password}</p>}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-blue-600 text-white text-sm font-medium py-2.5 hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <p className="text-[11px] uppercase tracking-wider text-gray-400 mt-5">
        Test chat site · dev environment
      </p>
    </div>
  );
}
