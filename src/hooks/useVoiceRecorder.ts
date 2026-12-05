import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_SECONDS, microphoneErrorMessage, pickRecordingMimeType } from "@/lib/audio";

export type RecorderStatus = "idle" | "starting" | "recording";

export interface Recording {
  blob: Blob;
  seconds: number;
}

/**
 * Records one voice note from the microphone.
 * - Stops automatically after MAX_VOICE_SECONDS.
 * - Reports when the microphone is really sending sound (`micLive`): many mics
 *   (Bluetooth headsets, some laptops) send silence for 1-2 s after they're switched on,
 *   so the UI says "Starting microphone…" until then, and words aren't lost.
 * - Reports the live sound level (0-1) for a level bar.
 * - Always releases the microphone when done, cancelled or the page closes.
 */
export function useVoiceRecorder(onRecorded: (r: Recording) => void, onError: (message: string) => void) {
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [seconds, setSeconds] = useState(0);
  const [micLive, setMicLive] = useState(false);
  const [noSignal, setNoSignal] = useState(false); // still nothing after a few seconds
  const [level, setLevel] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const meterRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const mountedRef = useRef(true);
  const onRecordedRef = useRef(onRecorded);
  const onErrorRef = useRef(onError);
  onRecordedRef.current = onRecorded;
  onErrorRef.current = onError;

  const releaseMicrophone = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterRef.current !== null) {
      window.clearInterval(meterRef.current);
      meterRef.current = null;
    }
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") rec.stop(); // "stop" event finishes the job
  }, []);

  const cancel = useCallback(() => {
    cancelledRef.current = true;
    stop();
  }, [stop]);

  /** Watch the microphone's sound: live once it sends anything but silence, plus a 0-1 level */
  const startMeter = useCallback((stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      void ctx.resume().catch(() => undefined);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const began = Date.now();
      let live = false;
      meterRef.current = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        let sum = 0;
        for (const x of buf) {
          const a = Math.abs(x);
          if (a > peak) peak = a;
          sum += x * x;
        }
        // A mic that is still switching on sends exact zeros; any real room noise is above this
        if (!live && peak > 0.0001) {
          live = true;
          setMicLive(true);
        }
        if (!live && Date.now() - began > 4000) setNoSignal(true);
        setLevel(Math.min(1, Math.sqrt(Math.sqrt(sum / buf.length)) * 2.4));
      }, 80);
    } catch {
      setMicLive(true); // no meter in this browser: behave as before
    }
  }, []);

  const start = useCallback(async () => {
    if (recorderRef.current) return;
    setStatus("starting");
    cancelledRef.current = false;
    chunksRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      if (!mountedRef.current) {
        // Page closed while the browser was asking for permission: turn the mic straight off
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = pickRecordingMimeType();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = rec;

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const elapsed = (Date.now() - startedAtRef.current) / 1000;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || mimeType || "audio/webm" });
        chunksRef.current = [];
        releaseMicrophone();
        setStatus("idle");
        setSeconds(0);
        setMicLive(false);
        setNoSignal(false);
        setLevel(0);
        if (!cancelledRef.current) onRecordedRef.current({ blob, seconds: elapsed });
      };
      rec.onerror = () => {
        cancelledRef.current = true;
        releaseMicrophone();
        setStatus("idle");
        setSeconds(0);
        setMicLive(false);
        setNoSignal(false);
        setLevel(0);
        onErrorRef.current("Recording failed. Please try again or type your message.");
      };

      // Recording starts at once (nothing is lost); the meter tells us when real sound arrives
      startedAtRef.current = Date.now();
      rec.start(250);
      setSeconds(0);
      setMicLive(false);
      setNoSignal(false);
      setLevel(0);
      setStatus("recording");
      startMeter(stream);
      timerRef.current = window.setInterval(() => {
        const s = (Date.now() - startedAtRef.current) / 1000;
        setSeconds(s);
        if (s >= MAX_VOICE_SECONDS) stop(); // hard limit
      }, 200);
    } catch (err) {
      releaseMicrophone();
      if (!mountedRef.current) return;
      setStatus("idle");
      onErrorRef.current(microphoneErrorMessage(err));
    }
  }, [releaseMicrophone, stop, startMeter]);

  // Page closing (or signing out) while recording: discard and release the mic
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelledRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") rec.stop();
      releaseMicrophone();
    };
  }, [releaseMicrophone]);

  return { status, seconds, start, stop, cancel, micLive, noSignal, level };
}
