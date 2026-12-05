import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { formatSeconds } from "@/lib/audio";

// Only one voice note plays at a time (like WhatsApp)
let playing: HTMLAudioElement | null = null;

interface Props {
  /** blob: URL of the recording, kept in browser memory only */
  src: string;
  /** Length measured while recording (used until the audio reports its own) */
  seconds: number;
  /** What n8n heard, or a status line */
  caption?: string;
}

/** A WhatsApp-style voice-note player inside the user's chat bubble. */
export default function VoiceBubble({ src, seconds, caption }: Props) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(seconds);

  useEffect(() => {
    const a = audioRef.current;
    return () => {
      if (a && playing === a) playing = null;
      a?.pause();
    };
  }, []);

  const toggle = async () => {
    const a = audioRef.current;
    if (!a) return;
    if (!a.paused) {
      a.pause();
      return;
    }
    if (playing && playing !== a) playing.pause();
    playing = a;
    try {
      await a.play();
    } catch {
      setIsPlaying(false);
    }
  };

  const seekTo = (fraction: number) => {
    const a = audioRef.current;
    if (!a || !duration) return;
    a.currentTime = Math.max(0, Math.min(1, fraction)) * duration;
    setCurrent(a.currentTime);
  };

  const onBarClick = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    seekTo((e.clientX - r.left) / r.width);
  };

  const onBarKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const a = audioRef.current;
    if (!a || !duration) return;
    if (e.key === "ArrowRight") seekTo((a.currentTime + 2) / duration);
    if (e.key === "ArrowLeft") seekTo((a.currentTime - 2) / duration);
  };

  const progress = duration ? Math.min(100, (current / duration) * 100) : 0;
  const shown = isPlaying || current > 0 ? current : duration;

  return (
    <div className="w-64 max-w-full">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
      />
      <div className="flex items-center gap-3">
        <button
          onClick={() => void toggle()}
          aria-label={isPlaying ? "Pause voice note" : "Play voice note"}
          className="h-9 w-9 shrink-0 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center"
        >
          {isPlaying ? (
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-4 w-4 ml-0.5" fill="currentColor" aria-hidden>
              <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" />
            </svg>
          )}
        </button>
        <div className="flex-1 min-w-0">
          <div
            role="slider"
            tabIndex={0}
            aria-label="Voice note position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(current)}
            onClick={onBarClick}
            onKeyDown={onBarKey}
            className="relative h-4 cursor-pointer flex items-center"
          >
            <div className="h-1 w-full rounded-full bg-white/30" />
            <div className="absolute left-0 h-1 rounded-full bg-white" style={{ width: `${progress}%` }} />
            <div
              className="absolute h-3 w-3 rounded-full bg-white shadow -translate-x-1/2"
              style={{ left: `${progress}%` }}
            />
          </div>
          <div className="flex justify-between text-[11px] text-white/80 mt-0.5">
            <span>{formatSeconds(shown)}</span>
            <span aria-hidden>🎤</span>
          </div>
        </div>
      </div>
      {caption && <p className="mt-2 text-sm whitespace-pre-wrap border-t border-white/20 pt-2">{caption}</p>}
    </div>
  );
}
