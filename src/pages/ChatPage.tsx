import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthContext";
import { SessionExpiredError } from "@/api/auth";
import {
  AssistantError,
  sendMessage,
  sendVoice,
  startNewSession,
  switchToSession,
  type AlertInfo,
  type AssistantResponse,
  type FormAnswers,
  type Stage,
} from "@/api/assistant";
import MessageList, { type ChatMessage } from "@/components/MessageList";
import MessageInput from "@/components/MessageInput";
import AlertPanel from "@/components/AlertPanel";
import type { FormSubmission } from "@/components/AnswerCard";
import type { Recording } from "@/hooks/useVoiceRecorder";
import { MAX_VOICE_BYTES, MIN_VOICE_SECONDS, toWav16kMono, formatSeconds } from "@/lib/audio";

const STAGE_LABEL: Record<string, string> = {
  collecting: "Collecting details",
  awaiting_confirmation: "Waiting for your confirmation",
  priced: "Priced",
  cancelled: "Cancelled",
};

/** A typed "undo" right after the Cancel / New quote button restores that quote */
const UNDO_TEXT = /^\s*(undo|undo (that|it|cancel)|bring (it|that|the quote|my quote) back|restore( it| the quote| my quote)?)\W*$/i;

/** Ask "are you sure?" once the quote has at least this many messages from the user */
const CONFIRM_AFTER_USER_MESSAGES = 2;

type CancelMode = "cancel" | "new";

/** What the Cancel / New quote button put aside, so "Undo" can bring it back */
interface UndoSnapshot {
  mode: CancelMode;
  sessionId: string;
  messages: ChatMessage[];
  stage: Stage;
  hadPendingReply: boolean;
}

let counter = 0;
const newId = () => `${Date.now()}-${++counter}`;

export default function ChatPage() {
  const { user, signOut } = useAuth();
  const greeting: ChatMessage = {
    id: "greeting",
    role: "assistant",
    text:
      `Hi ${user?.displayName ?? ""}! Tell me the product and window details, for example:\n` +
      `"Zebra shade for the bedroom, 48 3/8 by 60 inches, inside mount."\n\n` +
      `All measurements are in inches. You can also send a voice note with the 🎤 button.\n` +
      `Say "cancel" or "new quote" at any time to start again.`,
  };

  const [messages, setMessages] = useState<ChatMessage[]>([greeting]);
  const [alerts, setAlerts] = useState<AlertInfo[]>([]);
  const [stage, setStage] = useState<Stage>("collecting");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [confirming, setConfirming] = useState<CancelMode | null>(null);
  const [undoSnap, setUndoSnapState] = useState<UndoSnapshot | null>(null);

  // Latest values for the event handlers below
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const undoRef = useRef<UndoSnapshot | null>(null);
  const setUndoSnap = (s: UndoSnapshot | null) => {
    undoRef.current = s;
    setUndoSnapState(s);
  };

  // A ref (not state) so two very fast clicks/Enter presses can't send twice
  const inFlight = useRef(false);
  // The reply we're waiting for; Cancel / New quote stops waiting for it
  const abortRef = useRef<AbortController | null>(null);
  // Goes up on every Cancel / New quote / Undo: answers from before are ignored
  const epoch = useRef(0);
  // Ignore answers that arrive after this page has closed (e.g. after Sign out),
  // so an old request can never sign out or change the next session
  const alive = useRef(true);

  // Voice notes are kept only in this tab's memory for play-back (never saved anywhere).
  const audioUrls = useRef(new Set<string>());
  const keepAudio = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    audioUrls.current.add(url);
    return url;
  };
  const releaseAudioOf = (msgs: ChatMessage[]) => {
    for (const m of msgs) {
      if (m.audioUrl && audioUrls.current.delete(m.audioUrl)) URL.revokeObjectURL(m.audioUrl);
    }
  };

  useEffect(() => {
    alive.current = true;
    const urls = audioUrls.current;
    return () => {
      alive.current = false;
      abortRef.current?.abort();
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const add = (m: Omit<ChatMessage, "id">) => {
    const id = newId();
    setMessages((prev) => [...prev, { ...m, id }]);
    return id;
  };
  const updateText = (id: string, text: string) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, text } : m)));
  const patchMessage = (id: string, patch: Partial<ChatMessage>) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  /** Once the user answers another way (typing, voice), older answer cards stop being clickable */
  const closeOpenForms = (exceptId?: string) =>
    setMessages((prev) =>
      prev.map((m) => (m.formStatus === "open" && m.id !== exceptId ? { ...m, formStatus: "closed" } : m)),
    );
  const setAudio = (id: string, audioUrl: string, audioSeconds: number) =>
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, audioUrl, audioSeconds } : m)));

  const pushAlert = (a: AlertInfo) => setAlerts((prev) => [a, ...prev]);

  /** Stop waiting for the current reply (n8n may still finish it, in the old session). */
  const stopWaiting = () => {
    epoch.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    inFlight.current = false;
    setBusy(false);
  };

  /** Once the user carries on with the new quote, the cancelled one can't be undone any more */
  const dropUndo = () => {
    const snap = undoRef.current;
    if (!snap) return;
    releaseAudioOf(snap.messages);
    setUndoSnap(null);
  };

  /**
   * Shared by text and voice: runs one request, shows the answer,
   * and handles every error the same way.
   */
  const run = useCallback(
    async (
      request: (signal: AbortSignal) => Promise<AssistantResponse>,
      onFail?: (e: AssistantError | null) => void,
    ) => {
      const myEpoch = epoch.current;
      const stillCurrent = () => alive.current && epoch.current === myEpoch;
      const controller = new AbortController();
      abortRef.current = controller;
      inFlight.current = true;
      setBusy(true);
      try {
        const r = await request(controller.signal);
        if (!stillCurrent()) return null;
        add({
          role: "assistant",
          text: r.reply,
          price: r.price ?? undefined,
          correlationId: r.correlationId,
          form: r.form ?? undefined,
          formStatus: r.form ? "open" : undefined,
        });
        if (r.stage) setStage(r.stage);
        if (r.alert) pushAlert(r.alert);
        return r;
      } catch (err) {
        if (!stillCurrent()) return null;
        if (err instanceof SessionExpiredError) {
          await signOut("Your sign-in has expired. Please sign in again.");
          return null;
        }
        const ae = err instanceof AssistantError ? err : null;
        if (ae?.kind === "cancelled") return null;
        add({ role: "error", text: ae?.message ?? "Something went wrong. Please try again." });
        onFail?.(ae);
        if (ae && ae.kind !== "timeout") {
          pushAlert({
            severity: ae.kind === "offline" ? "CRITICAL" : "WARNING",
            team: "dev",
            errorClass: ae.kind === "offline" ? "N8N_UNREACHABLE" : `CHAT_${ae.kind.toUpperCase()}`,
            message: ae.message,
            httpStatus: ae.httpStatus ?? null,
            occurredAt: new Date().toISOString(),
          });
        }
        return null;
      } finally {
        if (epoch.current === myEpoch) {
          inFlight.current = false;
          abortRef.current = null;
          if (alive.current) setBusy(false);
        }
      }
    },
    [signOut],
  );

  /** Cancel / New quote buttons: start a fresh session, keep the old quote for Undo. */
  const cancelQuote = (mode: CancelMode, confirmed = false) => {
    const current = messagesRef.current;
    const userMessages = current.filter((m) => m.role === "user").length;
    if (!confirmed && userMessages >= CONFIRM_AFTER_USER_MESSAGES) {
      setConfirming(mode);
      return;
    }
    setConfirming(null);
    const hadPendingReply = inFlight.current;
    stopWaiting();
    const oldSessionId = startNewSession();

    dropUndo(); // only one step of undo
    setUndoSnap(
      userMessages > 0
        ? { mode, sessionId: oldSessionId, messages: current, stage: stageRef.current, hadPendingReply }
        : null,
    );
    setMessages(
      mode === "cancel"
        ? [greeting, { id: newId(), role: "assistant", text: "Quote cancelled. Tell me the product when you're ready to start a new one." }]
        : [greeting],
    );
    setStage(mode === "cancel" ? "cancelled" : "collecting");
    setDraft("");
  };

  /** Undo: switch back to the cancelled quote's session and show its messages again. */
  const undo = () => {
    const snap = undoRef.current;
    if (!snap) return;
    stopWaiting();
    releaseAudioOf(messagesRef.current); // anything said after cancelling is dropped
    switchToSession(snap.sessionId);
    setUndoSnap(null);
    setConfirming(null);
    setMessages([
      ...snap.messages,
      {
        id: newId(),
        role: "assistant",
        text: snap.hadPendingReply
          ? "Your quote is back. Your last message was still being answered when you cancelled, so its reply isn't shown. Send it again if something looks missing."
          : "Your quote is back. Carry on where you left off.",
      },
    ]);
    setStage(snap.stage === "cancelled" ? "collecting" : snap.stage);
  };

  /**
   * Send one message. `display` = what the bubble shows (a button's label),
   * `form` = tapped answers sent as exact values, `fromCard` = the card they came from.
   */
  const send = useCallback(
    async (text: string, opts: { display?: string; form?: FormAnswers; fromCard?: string } = {}) => {
      const chatInput = text.trim();
      if (!chatInput || inFlight.current) return;
      if (!opts.form && undoRef.current && UNDO_TEXT.test(chatInput)) {
        setDraft("");
        undo();
        return;
      }
      dropUndo();
      setConfirming(null);
      closeOpenForms(opts.fromCard);
      add({ role: "user", text: opts.display ?? chatInput });
      if (!opts.fromCard) setDraft("");
      await run(
        (signal) => sendMessage(chatInput, signal, opts.form),
        (ae) => {
          if (opts.fromCard) {
            // Not sent: let them tap Send answers again
            if (ae?.kind === "timeout" || ae?.kind === "offline" || ae?.kind === "server")
              patchMessage(opts.fromCard, { formStatus: "open", formChips: undefined });
          } else if (ae?.kind === "timeout" || ae?.kind === "offline") setDraft(chatInput); // let them resend
        },
      );
    },
    [run],
  );

  /** "Send answers" on a card: exact values to n8n, a readable line in the chat */
  const onFormSubmit = (messageId: string, s: FormSubmission) => {
    if (inFlight.current) return;
    patchMessage(messageId, { formStatus: "answered", formChips: s.chips });
    void send(s.text, { form: s.answers, fromCard: messageId });
  };

  /** A button on a card: sends its message ("yes", a product name…), or just opens the message box */
  const onFormButton = (messageId: string, label: string, sendText: string | null) => {
    if (sendText === null) {
      document.getElementById("chat-message-input")?.focus();
      return;
    }
    if (inFlight.current) return;
    patchMessage(messageId, { formStatus: "closed" });
    void send(sendText, { display: label, fromCard: messageId });
  };

  const sendVoiceNote = useCallback(
    async ({ blob, seconds }: Recording) => {
      if (inFlight.current) {
        add({ role: "error", text: "Please wait for the current answer, then record the voice note again." });
        return;
      }
      if (seconds < MIN_VOICE_SECONDS || blob.size === 0) {
        add({ role: "error", text: "That voice note was too short. Hold on a moment longer and try again." });
        return;
      }
      dropUndo();
      setConfirming(null);
      closeOpenForms();
      const myEpoch = epoch.current;
      const stillCurrent = () => alive.current && epoch.current === myEpoch;
      const label = `🎤 Voice note (${formatSeconds(seconds)})`; // shown only until the player is ready
      inFlight.current = true; // block other sends while converting
      setBusy(true);
      const bubbleId = add({ role: "user", text: `${label} — processing…` });
      const fail = (text: string) => {
        if (!stillCurrent()) return;
        inFlight.current = false;
        setBusy(false);
        updateText(bubbleId, "");
        add({ role: "error", text });
      };

      let wav: Blob;
      try {
        wav = await toWav16kMono(blob);
      } catch {
        // Still let them listen to what they recorded
        if (stillCurrent()) setAudio(bubbleId, keepAudio(blob), seconds);
        fail("This browser couldn't prepare the voice note. Please type your message instead.");
        return;
      }
      if (!stillCurrent()) return; // cancelled while converting: don't send it
      // The player uses the exact WAV that is sent to n8n (plays in every browser)
      setAudio(bubbleId, keepAudio(wav), seconds);
      updateText(bubbleId, "Sending…");
      if (wav.size > MAX_VOICE_BYTES) {
        fail("That voice note is too large. Please record a shorter one.");
        return;
      }

      const r = await run((signal) => sendVoice(wav, signal));
      if (!stillCurrent()) return;
      const heard = r?.transcript?.trim();
      // Under the player: what n8n heard (like a WhatsApp transcript)
      updateText(bubbleId, heard ? `“${heard}”` : "");
    },
    [run],
  );

  const onVoiceError = useCallback((message: string) => {
    add({ role: "error", text: message });
  }, []);

  const quoteInProgress = messages.some((m) => m.role === "user") && stage !== "cancelled";

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center gap-3 px-5 py-3 bg-white border-b border-gray-200">
        <img src="/images/shadesMatricsLogo.png" alt="" className="h-7 w-7" />
        <h1 className="font-semibold">Quote Assistant</h1>
        <span className="ml-auto text-sm text-gray-500 hidden sm:inline">
          Signed in as {user?.displayName}
          {user?.username ? ` (${user.username})` : ""}
        </span>
        {quoteInProgress && (
          <button
            onClick={() => cancelQuote("cancel")}
            className="text-sm border border-red-200 text-red-700 rounded-lg px-3 py-1.5 hover:bg-red-50"
          >
            Cancel quote
          </button>
        )}
        <button
          onClick={() => cancelQuote("new")}
          className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 hover:bg-gray-50"
        >
          New quote
        </button>
        <button
          onClick={() => void signOut()}
          className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 hover:bg-gray-50"
        >
          Sign out
        </button>
      </header>

      <div className="flex-1 min-h-0 flex">
        <main className="flex-1 min-w-0 flex flex-col">
          <MessageList messages={messages} busy={busy} onFormSubmit={onFormSubmit} onFormButton={onFormButton} />
          <div className="border-t border-gray-200 bg-white px-4 py-3">
            {confirming && (
              <div
                role="alertdialog"
                aria-label="Confirm"
                className="mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm"
              >
                <span className="text-amber-900">
                  {confirming === "cancel" ? "Cancel this quote?" : "Start a new quote?"} The answers given so far
                  will be cleared (you can undo straight after).
                </span>
                <span className="ml-auto flex gap-2">
                  <button
                    onClick={() => setConfirming(null)}
                    className="border border-gray-300 bg-white rounded-lg px-3 py-1 hover:bg-gray-50"
                  >
                    Keep quote
                  </button>
                  <button
                    onClick={() => cancelQuote(confirming, true)}
                    className="rounded-lg bg-red-600 text-white px-3 py-1 hover:bg-red-700"
                  >
                    {confirming === "cancel" ? "Yes, cancel" : "Yes, start new"}
                  </button>
                </span>
              </div>
            )}
            {undoSnap && !confirming && (
              <div className="mb-2 flex items-center gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-sm" role="status">
                <span className="text-gray-700">
                  {undoSnap.mode === "cancel" ? "Quote cancelled." : "Started a new quote."}
                </span>
                <button onClick={undo} className="ml-auto font-medium text-blue-700 hover:underline">
                  Undo
                </button>
              </div>
            )}
            <div className="mb-2">
              <span
                className={`inline-block text-xs rounded-full border px-3 py-1 ${
                  stage === "cancelled"
                    ? "bg-red-50 border-red-200 text-red-700"
                    : "bg-gray-100 border-gray-200 text-gray-700"
                }`}
              >
                {STAGE_LABEL[stage] ?? stage}
              </span>
            </div>
            <MessageInput
              value={draft}
              onChange={setDraft}
              onSend={send}
              onVoice={(r) => void sendVoiceNote(r)}
              onVoiceError={onVoiceError}
              disabled={busy}
            />
          </div>
        </main>

        <AlertPanel alerts={alerts} onClear={() => setAlerts([])} />
      </div>
    </div>
  );
}
