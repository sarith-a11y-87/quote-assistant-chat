import { useEffect, useRef, useState } from "react";
import type { AssistantForm, PriceInfo } from "@/api/assistant";
import PriceCard from "./PriceCard";
import VoiceBubble from "./VoiceBubble";
import AnswerCard, { type FormSubmission } from "./AnswerCard";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  price?: PriceInfo;
  correlationId?: string;
  /** Voice note: in-memory (blob:) address for play-back; never saved anywhere */
  audioUrl?: string;
  /** Recorded length in seconds */
  audioSeconds?: number;
  /** Buttons / boxes to answer this assistant message */
  form?: AssistantForm;
  /** open = can be answered; answered = shows the chosen chips; closed = moved on */
  formStatus?: "open" | "answered" | "closed";
  formChips?: string[];
}

interface Props {
  messages: ChatMessage[];
  busy: boolean;
  onFormSubmit: (messageId: string, s: FormSubmission) => void;
  onFormButton: (messageId: string, label: string, send: string | null) => void;
}

/**
 * With buttons on screen, the "• Field: a, b, c" lines repeat them: show
 * "Please choose:" instead (problem messages above them stay).
 */
const textFor = (m: ChatMessage) => {
  if (m.form?.type !== "fields" || m.formStatus === "closed") return m.text;
  const labels = m.form.fields.map((f) => f.label.toLowerCase());
  const kept = m.text
    .split("\n")
    .filter((line) => {
      const t = line.trim();
      if (!t.startsWith("•")) return true;
      const name = t.slice(1).split(/[:(]/)[0].trim().toLowerCase();
      return !labels.includes(name);
    })
    .join("\n")
    .replace(/Please tell me:\s*$/, "Please choose:")
    .trim();
  return kept || "Please choose:";
};

export default function MessageList({ messages, busy, onFormSubmit, onFormButton }: Props) {
  const endRef = useRef<HTMLDivElement>(null);
  // The summary whose "Change something" edit card is open
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 space-y-3">
      {messages.map((m) => {
        if (m.role === "user") {
          return (
            <div key={m.id} className="flex justify-end">
              <div className="max-w-[75%] rounded-2xl rounded-br-sm bg-blue-600 text-white px-4 py-2 text-sm whitespace-pre-wrap">
                {m.audioUrl ? (
                  <VoiceBubble src={m.audioUrl} seconds={m.audioSeconds ?? 0} caption={m.text} />
                ) : (
                  m.text
                )}
              </div>
            </div>
          );
        }
        if (m.role === "error") {
          return (
            <div key={m.id} className="flex">
              <div className="max-w-[75%] rounded-2xl bg-red-50 border border-red-200 text-red-700 px-4 py-2 text-sm">
                {m.text}
              </div>
            </div>
          );
        }
        const editing = editingId === m.id && m.formStatus === "open";
        const wide = m.formStatus === "open" && (m.form?.type === "fields" || editing);
        return (
          <div key={m.id} className="flex flex-col items-start">
            <div
              className={`rounded-2xl rounded-bl-sm bg-white border border-gray-200 px-4 py-2 text-sm ${
                wide ? `w-full ${editing ? "max-w-[760px]" : "max-w-[640px]"} py-3` : "max-w-[75%]"
              }`}
            >
              <div className="whitespace-pre-wrap">{textFor(m)}</div>
              {m.form && (
                <AnswerCard
                  form={m.form}
                  status={m.formStatus ?? "closed"}
                  chips={m.formChips}
                  disabled={busy}
                  onSubmit={(s) => onFormSubmit(m.id, s)}
                  onButton={(label, send) => onFormButton(m.id, label, send)}
                  editing={editing}
                  onEditing={(on) => setEditingId(on ? m.id : null)}
                />
              )}
            </div>
            {m.form?.type === "fields" && m.formStatus === "open" && (
              <span className="text-xs text-gray-500 mt-1 ml-1.5">Tap to choose · you can still type or send a voice note</span>
            )}
            {m.price && <PriceCard price={m.price} />}
            {m.correlationId && <span className="text-[11px] text-gray-400 mt-1 ml-1">ref {m.correlationId}</span>}
          </div>
        );
      })}

      {busy && (
        <div className="flex">
          <div className="rounded-2xl bg-white border border-gray-200 px-4 py-2 text-sm text-gray-500">
            <span className="animate-pulse">Assistant is typing…</span>
          </div>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}
