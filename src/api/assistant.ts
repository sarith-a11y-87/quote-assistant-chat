import axios from "axios";
import { ensureFreshToken, refreshAccessToken, SessionExpiredError } from "./auth";
import { getAccessToken, http } from "./http";

const WEBHOOK_PATH = import.meta.env.VITE_N8N_WEBHOOK_PATH || "/webhook/quote-assistant";
const WEBHOOK_URL = `/n8n${WEBHOOK_PATH}`;
const TIMEOUT_MS = 45_000; // two AI calls + API retries can take a while

export type Stage = "collecting" | "awaiting_confirmation" | "priced" | string;

export interface PriceInfo {
  unitPrice: number;
  lineTotal: number;
  currency: string;
}

export interface AlertInfo {
  severity: "CRITICAL" | "WARNING" | string;
  team?: string;
  errorClass: string;
  message?: string;
  httpStatus?: number | null;
  attempts?: number | null;
  apiPath?: string | null;
  correlationId?: string;
  userName?: string;
  productSubType?: string | null;
  occurredAt?: string;
}

/** The one JSON answer the n8n workflow returns for every message. */
/** One question the assistant asks, as data, so the chat shows buttons / boxes */
export interface FormField {
  key: string;
  label: string;
  type: "choice" | "number" | "fraction" | "yesno" | "text" | "readonly";
  required: boolean;
  unit?: string | null;
  /** parent = the option of the field it depends on (e.g. a colour's fabric) */
  options?: { value: string; label: string; parent?: string | null }[];
  allowOther?: boolean;
  integer?: boolean;
  min?: number | null;
  max?: number | null;
  /** Edit card only: the current value, and what this field's options depend on */
  value?: string;
  dependsOn?: string | null;
  /** Options keyed "grandparent:parent" (e.g. tier by fabric + colour) */
  parentPair?: boolean;
  grandKey?: string | null;
  /** Read-only fields (e.g. chain length): what to show and why it can't be edited */
  display?: string;
  note?: string;
}

/** "Change something": every detail of the quote, grouped into sections */
export interface EditSection {
  title: string;
  fields: FormField[];
}

/** Answer options sent with a reply: fields to fill in, or buttons that send a message */
export type AssistantForm =
  | { type: "fields"; fields: FormField[] }
  | {
      type: "buttons";
      /** send: null = no message (edit: true opens the edit card instead) */
      buttons: { label: string; send: string | null; primary?: boolean; edit?: boolean }[];
      edit?: { title: string; sections: EditSection[] };
    };

/** Tapped answers sent back to n8n (exact field keys and option values) */
export interface FormAnswers {
  values: { fieldKey: string; value: string }[];
}

export interface AssistantResponse {
  reply: string;
  stage?: Stage;
  price?: PriceInfo | null;
  alert?: AlertInfo | null;
  errorClass?: string | null;
  correlationId?: string;
  /** Buttons / boxes for answering this reply */
  form?: AssistantForm | null;
  /** "voice" when the message was a voice note */
  inputType?: "text" | "voice" | string;
  /** What n8n heard in a voice note (shown in the user's bubble) */
  transcript?: string | null;
}

/** "cancelled" = the user cancelled the quote while waiting; not an error to show */
export type AssistantErrorKind = "timeout" | "offline" | "server" | "bad_response" | "cancelled";

export class AssistantError extends Error {
  kind: AssistantErrorKind;
  httpStatus?: number;
  constructor(kind: AssistantErrorKind, message: string, httpStatus?: number) {
    super(message);
    this.name = "AssistantError";
    this.kind = kind;
    this.httpStatus = httpStatus;
  }
}

const SESSION_KEY = "qa.sessionId";

/**
 * crypto.randomUUID() only exists on secure pages (https or localhost).
 * If the site is opened another way (e.g. a LAN IP), fall back to
 * crypto.getRandomValues(), which works everywhere and is still unguessable.
 */
const newRandomId = (): string => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** One chat = one session ID, kept per browser tab so a reload continues the same quote. */
export const getSessionId = (): string => {
  let id = sessionStorage.getItem(SESSION_KEY);
  if (!id) {
    id = newRandomId();
    sessionStorage.setItem(SESSION_KEY, id);
  }
  return id;
};

export const clearSessionId = () => sessionStorage.removeItem(SESSION_KEY);

/**
 * Cancel / New quote: switch this tab to a brand-new session ID and return the old one.
 * Any reply still being worked on in n8n is saved under the OLD session, so it can
 * never bring the cancelled quote back. The old ID is kept for "Undo".
 */
export const startNewSession = (): string => {
  const old = getSessionId();
  sessionStorage.setItem(SESSION_KEY, newRandomId());
  return old;
};

/** Undo: go back to an earlier session ID (its saved answers are still in n8n). */
export const switchToSession = (id: string) => sessionStorage.setItem(SESSION_KEY, id);

const cancelled = () => new AssistantError("cancelled", "Stopped waiting for the answer.");

const post = async (
  sessionId: string,
  chatInput: string,
  token: string,
  signal?: AbortSignal,
  form?: FormAnswers,
) => {
  try {
    const res = await http.post<AssistantResponse>(
      WEBHOOK_URL,
      form ? { sessionId, chatInput, form } : { sessionId, chatInput },
      {
        timeout: TIMEOUT_MS,
        signal,
        headers: { Authorization: `Bearer ${token}` },
        withCredentials: false, // n8n needs only the bearer token
      },
    );
    const data = res.data;
    if (!data || typeof data !== "object" || typeof data.reply !== "string") {
      throw new AssistantError("bad_response", "The assistant sent an answer I couldn't read.", res.status);
    }
    return data;
  } catch (err) {
    if (err instanceof AssistantError) throw err;
    if (axios.isCancel(err) || signal?.aborted) throw cancelled();
    if (axios.isAxiosError(err)) {
      if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
        throw new AssistantError("timeout", "The assistant is taking too long. Please try again.");
      }
      const status = err.response?.status;
      const body = err.response?.data as { proxyError?: string } | undefined;
      if (!err.response || body?.proxyError === "n8n_unreachable") {
        throw new AssistantError("offline", "The assistant is offline.", status);
      }
      if (status === 404) {
        throw new AssistantError(
          "server",
          "The assistant workflow isn't listening (HTTP 404).",
          status,
        );
      }
      throw new AssistantError("server", "Something went wrong on our side. Please try again.", status);
    }
    throw new AssistantError("server", "Something went wrong on our side. Please try again.");
  }
};

/**
 * Voice notes are sent as multipart/form-data with fetch (not axios: the shared
 * axios instance defaults to JSON and would turn the FormData into JSON).
 * Errors are mapped exactly like text messages.
 */
const postVoice = async (
  sessionId: string,
  audio: Blob,
  token: string,
  signal?: AbortSignal,
): Promise<AssistantResponse> => {
  const form = new FormData();
  form.append("sessionId", sessionId);
  form.append("audio", audio, "voice.wav");

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  // The user pressed Cancel / New quote: stop waiting too
  const onUserAbort = () => controller.abort();
  if (signal?.aborted) throw cancelled();
  signal?.addEventListener("abort", onUserAbort, { once: true });
  let res: Response;
  try {
    res = await fetch(WEBHOOK_URL, {
      method: "POST",
      body: form, // the browser sets the multipart boundary itself
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit", // n8n needs only the bearer token
      signal: controller.signal,
    });
  } catch (err) {
    if (signal?.aborted) throw cancelled();
    if ((err as { name?: string })?.name === "AbortError") {
      throw new AssistantError("timeout", "The assistant is taking too long. Please try again.");
    }
    throw new AssistantError("offline", "The assistant is offline.");
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", onUserAbort);
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    if ((data as { proxyError?: string } | null)?.proxyError === "n8n_unreachable") {
      throw new AssistantError("offline", "The assistant is offline.", res.status);
    }
    if (res.status === 404) {
      throw new AssistantError("server", "The assistant workflow isn't listening (HTTP 404).", res.status);
    }
    if (res.status === 413) {
      throw new AssistantError("server", "That voice note is too large. Please record a shorter one.", res.status);
    }
    throw new AssistantError("server", "Something went wrong on our side. Please try again.", res.status);
  }
  const body = data as AssistantResponse | null;
  if (!body || typeof body !== "object" || typeof body.reply !== "string") {
    throw new AssistantError("bad_response", "The assistant sent an answer I couldn't read.", res.status);
  }
  return body;
};

/**
 * Send one voice note (WAV) to n8n. Same token rules as sendMessage.
 * The response's `transcript` is what the workflow heard.
 */
export const sendVoice = async (audio: Blob, signal?: AbortSignal): Promise<AssistantResponse> => {
  const sessionId = getSessionId();
  const token = await ensureFreshToken(60);
  if (signal?.aborted) throw cancelled();
  const first = await postVoice(sessionId, audio, token, signal);

  if (first.errorClass === "SESSION_EXPIRED") {
    const ok = await refreshAccessToken();
    const fresh = getAccessToken();
    if (!ok || !fresh) throw new SessionExpiredError();
    return postVoice(sessionId, audio, fresh, signal);
  }
  return first;
};

/**
 * Send one chat message to n8n with the user's current token.
 * - Refreshes the token first if it has less than 60 s left.
 * - If n8n still reports SESSION_EXPIRED, refreshes and resends once.
 * Throws SessionExpiredError when the user must sign in again.
 */
export const sendMessage = async (
  chatInput: string,
  signal?: AbortSignal,
  form?: FormAnswers,
): Promise<AssistantResponse> => {
  const sessionId = getSessionId();
  const token = await ensureFreshToken(60);
  if (signal?.aborted) throw cancelled();
  const first = await post(sessionId, chatInput, token, signal, form);

  if (first.errorClass === "SESSION_EXPIRED") {
    const ok = await refreshAccessToken();
    const fresh = getAccessToken();
    if (!ok || !fresh) throw new SessionExpiredError();
    return post(sessionId, chatInput, fresh, signal, form);
  }
  return first;
};
