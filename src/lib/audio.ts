// Voice-note helpers: record from the microphone, then convert to a small WAV file.
//
// Why WAV? Browsers record in different formats (Chrome/Edge: WebM, Safari: MP4,
// Firefox: Ogg). Gemini reliably accepts WAV, so every recording is converted to
// 16 kHz mono WAV here (about 32 KB per second, ~1.9 MB for 60 seconds).

export const MAX_VOICE_SECONDS = 60;
export const MIN_VOICE_SECONDS = 1;
export const MAX_VOICE_BYTES = 5 * 1024 * 1024;

/** True when this browser can record audio. */
export const canRecordAudio = (): boolean =>
  typeof window !== "undefined" &&
  !!navigator.mediaDevices?.getUserMedia &&
  typeof window.MediaRecorder !== "undefined";

/** Pick a recording format this browser supports. */
export const pickRecordingMimeType = (): string | undefined => {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  return candidates.find((t) => MediaRecorder.isTypeSupported?.(t));
};

/** Readable message for microphone errors. */
export const microphoneErrorMessage = (err: unknown): string => {
  const name = (err as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError")
    return "Microphone access was blocked. Allow the microphone for this site in your browser, then try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return "No microphone was found. Connect one and try again.";
  if (name === "NotReadableError")
    return "The microphone is being used by another app. Close it and try again.";
  return "The microphone couldn't be started. Please type your message instead.";
};

/** Convert any recording the browser can decode into 16 kHz mono 16-bit WAV. */
export const toWav16kMono = async (recording: Blob): Promise<Blob> => {
  const TARGET_RATE = 16_000;
  const input = await recording.arrayBuffer();

  const ctx = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(input);
  } finally {
    void ctx.close();
  }

  // Resample + mix down to one channel
  const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const offline = new OfflineAudioContext(1, length, TARGET_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  const samples = rendered.getChannelData(0);

  // 44-byte WAV header + 16-bit PCM samples
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeText(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeText(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
};

/** "0:07" style duration. */
export const formatSeconds = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
