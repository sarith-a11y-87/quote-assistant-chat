import { useEffect, useRef, type KeyboardEvent } from "react";
import { useVoiceRecorder, type Recording } from "@/hooks/useVoiceRecorder";
import { canRecordAudio, formatSeconds, MAX_VOICE_SECONDS } from "@/lib/audio";

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: (text: string) => void;
  /** Called with a finished voice note */
  onVoice: (r: Recording) => void;
  /** Called when the microphone can't be used */
  onVoiceError: (message: string) => void;
  disabled: boolean;
}

const voiceSupported = canRecordAudio();

export default function MessageInput({ value, onChange, onSend, onVoice, onVoiceError, disabled }: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { status, seconds, start, stop, cancel, micLive, noSignal, level } = useVoiceRecorder(onVoice, onVoiceError);
  const recording = status === "recording";

  useEffect(() => {
    if (!disabled && status === "idle") ref.current?.focus();
  }, [disabled, status]);

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sends; Shift+Enter adds a new line
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!disabled && value.trim()) onSend(value);
    }
  };

  if (recording) {
    const waiting = !micLive; // the mic is still switching on
    return (
      <div
        className={`flex flex-wrap gap-x-3 gap-y-2 items-center rounded-xl border px-3 py-2 ${
          waiting ? "border-amber-200 bg-amber-50" : "border-red-200 bg-red-50"
        }`}
      >
        <span
          className={`h-2.5 w-2.5 rounded-full ${waiting ? "bg-amber-500" : "bg-red-600 animate-pulse"}`}
          aria-hidden
        />
        <span role="status" className={`text-sm font-medium ${waiting ? "text-amber-800" : "text-red-700"}`}>
          {waiting
            ? noSignal
              ? "Can't hear the microphone. Check it isn't muted, or speak to test it."
              : "Starting microphone… wait a moment"
            : `Recording, speak now · ${formatSeconds(seconds)} / ${formatSeconds(MAX_VOICE_SECONDS)}`}
        </span>
        <LevelBar level={micLive ? level : 0} />
        <button
          onClick={cancel}
          className="ml-auto text-sm border border-gray-300 bg-white rounded-lg px-3 py-1.5 hover:bg-gray-50"
        >
          Cancel
        </button>
        <button
          onClick={stop}
          disabled={waiting && !noSignal}
          className="rounded-xl bg-blue-600 text-white text-sm font-medium px-5 py-2 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed"
        >
          Stop &amp; send
        </button>
      </div>
    );
  }

  return (
    <div className="flex gap-2 items-end">
      <textarea
        ref={ref}
        id="chat-message-input"
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        disabled={disabled}
        aria-label="Message"
        maxLength={2000}
        placeholder="Type the customer's requirement…  (Enter to send, Shift+Enter for a new line)"
        className="flex-1 resize-none rounded-xl border border-gray-300 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-200 disabled:bg-gray-50"
      />
      {voiceSupported && (
        <button
          onClick={() => void start()}
          disabled={disabled || status !== "idle"}
          title={`Record a voice note (up to ${MAX_VOICE_SECONDS} seconds)`}
          aria-label="Record a voice note"
          className="rounded-xl border border-gray-300 bg-white px-3 py-2.5 hover:bg-gray-50 disabled:opacity-50"
        >
          {/* microphone icon */}
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-gray-700" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
          </svg>
        </button>
      )}
      <button
        onClick={() => onSend(value)}
        disabled={disabled || !value.trim()}
        className="rounded-xl bg-blue-600 text-white text-sm font-medium px-5 py-2.5 hover:bg-blue-700 disabled:opacity-50"
      >
        Send
      </button>
    </div>
  );
}

/** Live sound level: 12 small bars that light up as you speak */
function LevelBar({ level }: { level: number }) {
  const lit = Math.round(level * 12);
  return (
    <span className="flex items-end gap-[3px] h-5" aria-hidden="true" title="Microphone level">
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className={`w-[4px] rounded-sm transition-[height,background-color] duration-75 ${
            i < lit ? (i < 8 ? "bg-green-500" : i < 11 ? "bg-amber-500" : "bg-red-500") : "bg-gray-300"
          }`}
          style={{ height: `${6 + (i % 4) * 3 + (i < lit ? 4 : 0)}px` }}
        />
      ))}
    </span>
  );
}
