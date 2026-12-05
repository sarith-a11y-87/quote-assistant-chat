import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "@/App";
import { AuthProvider } from "@/auth/AuthContext";
import { refreshAccessToken, userFromToken } from "@/api/auth";
import { getAccessToken } from "@/api/http";

// Like the ERP's main.tsx: try the refresh cookie BEFORE rendering,
// so a page reload keeps the user signed in (and runs only once).
async function bootstrap() {
  const restored = await refreshAccessToken();
  const initialUser = restored ? userFromToken(getAccessToken()) : null;

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <AuthProvider initialUser={initialUser}>
        <App />
      </AuthProvider>
    </StrictMode>,
  );
}

bootstrap();
