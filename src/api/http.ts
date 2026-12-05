import axios from "axios";

// Same idea as the ERP (src/api/axiosInstance.ts): the access token lives
// in memory only. It is never written to localStorage, sessionStorage or logs.
let accessToken: string | null = null;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

export const getAccessToken = () => accessToken;

export const clearAccessToken = () => {
  accessToken = null;
};

// All requests go to this site's own address (http://localhost:5173).
// The Vite proxy forwards /api/auth to the dev backend and /n8n to n8n.
export const http = axios.create({
  headers: { "Content-Type": "application/json" },
  withCredentials: true, // send/receive the backend's refresh-token cookie
  // Never wait forever: without a limit, a stuck sign-in or refresh call left a blank page
  timeout: 20_000,
});
