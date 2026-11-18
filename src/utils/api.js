import { API_BASE_URL } from "./constants";
export const apiBase = API_BASE_URL;

const DEV_AUTH_TOKEN_KEY = "cycleSenseDevToken";
const SESSION_HINT_COOKIE = "cycleSenseSessionHint";
const persistDevAuthToken = import.meta.env.DEV && !API_BASE_URL.startsWith("/");

function readDevAuthToken() {
  if (!persistDevAuthToken) return "";
  try {
    return window.sessionStorage.getItem(DEV_AUTH_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

let authToken = readDevAuthToken();

export function hasApiSessionHint() {
  if (persistDevAuthToken) return Boolean(authToken);
  if (typeof document === "undefined") return false;
  return document.cookie
    .split(";")
    .some((cookie) => cookie.trim() === `${SESSION_HINT_COOKIE}=1`);
}

export function clearApiSessionHint() {
  if (persistDevAuthToken) {
    setApiAuthToken("");
    return;
  }
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

export function setApiAuthToken(token) {
  authToken = token || "";
  if (!persistDevAuthToken) return;
  try {
    if (authToken) {
      window.sessionStorage.setItem(DEV_AUTH_TOKEN_KEY, authToken);
    } else {
      window.sessionStorage.removeItem(DEV_AUTH_TOKEN_KEY);
    }
  } catch {
    // Keep the in-memory token when browser storage is unavailable.
  }
}

export async function apiFetch(url, options) {
  const headers = {
    ...options?.headers,
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  };
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (!res.ok) {
    const error = new Error("API error");
    error.status = res.status;
    throw error;
  }
  return res.json();
}
