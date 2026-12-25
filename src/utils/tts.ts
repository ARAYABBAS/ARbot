// Bilingual neural Text-to-Speech (via /api/tts) with smart Web Speech API fallback
// Includes real-time Web Audio RMS lip-sync analysis for AR-BOT's 3D mouth animation.

export function isTtsSupported(): boolean {
  return typeof window !== "undefined" && (typeof Audio !== "undefined" || "speechSynthesis" in window);
}

export function stripMarkdownForSpeech(input: string): string {
  return input
    .replace(/```[\s\S]*?```/g, " kode program ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\n{2,}/g, ". ")
    .replace(/\n/g, ", ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Heuristic detector for English vs Indonesian per sentence/clause (used by browser TTS fallback)
const EN_WORDS = new Set([
  "the", "and", "you", "your", "that", "this", "with", "have", "what", "how",
  "are", "is", "was", "were", "will", "would", "can", "could", "should", "for",
  "from", "about", "hello", "hi", "hey", "good", "morning", "evening", "nice",
  "meet", "today", "really", "great", "awesome", "sure", "let's", "i'm", "it's",
  "don't", "didn't", "doesn't", "we're", "you're", "they're", "thanks", "thank",
  "please", "sorry", "sound", "sounds", "doing", "going", "want", "like", "know",
  "think", "mean", "very", "just", "here", "there", "when", "where", "why",
  "yes", "yeah", "nope", "practice", "english", "speak", "talk", "feeling",
]);

const ID_WORDS = new Set([
  "yang", "dan", "di", "ke", "dari", "ini", "itu", "untuk", "dengan", "pada",
  "adalah", "bisa", "juga", "tidak", "gak", "nggak", "iya", "ya", "halo", "hai",
  "saya", "aku", "kamu", "anda", "kita", "kami", "mereka", "ada", "sudah",
  "belum", "akan", "mau", "ingin", "apa", "siapa", "kapan", "dimana", "kenapa",
  "bagaimana", "gimana", "banget", "sangat", "kalau", "jika", "tapi", "tetapi",
  "atau", "karena", "jadi", "boleh", "mari", "ayo", "coba", "contoh", "artinya",
  "bahasa", "kalimat", "percakapan", "belajar", "hari", "bantu", "terima", "kasih",
]);

function detectChunkLang(text: string): "en-US" | "id-ID" {
  const words = text.toLowerCase().match(/[a-z']+/g) || [];
  let enScore = 0;
  let idScore = 0;
  for (const w of words) {
    if (EN_WORDS.has(w)) enScore += 1;
    if (ID_WORDS.has(w)) idScore += 1;
  }
  if (enScore > idScore) return "en-US";
  return "id-ID";
}

function splitIntoChunks(text: string, maxLen = 190): string[] {
  const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];
  const chunks: string[] = [];
  let current = "";

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    if ((current + " " + sentence).trim().length <= maxLen) {
      current = (current + " " + sentence).trim();
    } else {
      if (current) chunks.push(current);
      current = sentence.slice(0, maxLen * 2);
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function pickBestVoice(lang: "en-US" | "id-ID"): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const isMaleName = (name: string) =>
    /\b(guy|david|mark|daniel|george|rishi|ardi|male|pria|boy)\b/i.test(name);

  if (lang === "en-US") {
    const preferredFemaleNames = [
      "aria",
      "jenny",
      "samantha",
      "ava",
      "allison",
      "zira",
      "female",
      "google us english",
    ];
    for (const pref of preferredFemaleNames) {
      const hit = voices.find(
        (v) =>
          v.lang.toLowerCase().startsWith("en") &&
          v.name.toLowerCase().includes(pref) &&
          !isMaleName(v.name)
      );
      if (hit) return hit;
    }
    return (
      voices.find(
        (v) => v.lang.toLowerCase() === "en-us" && !isMaleName(v.name)
      ) ||
      voices.find(
        (v) => v.lang.toLowerCase().startsWith("en") && !isMaleName(v.name)
      ) ||
      voices.find((v) => v.lang.toLowerCase().startsWith("en")) ||
      null
    );
  }

  const preferredIdFemale = ["gadis", "female", "google bahasa indonesia"];
  for (const pref of preferredIdFemale) {
    const hit = voices.find(
      (v) =>
        (v.lang.toLowerCase().startsWith("id") ||
          v.lang.toLowerCase().startsWith("in")) &&
        v.name.toLowerCase().includes(pref) &&
        !isMaleName(v.name)
    );
    if (hit) return hit;
  }

  return (
    voices.find(
      (v) => v.lang.toLowerCase() === "id-id" && !isMaleName(v.name)
    ) ||
    voices.find(
      (v) =>
        (v.lang.toLowerCase().startsWith("id") ||
          v.lang.toLowerCase().startsWith("in")) &&
        !isMaleName(v.name)
    ) ||
    voices.find((v) => v.name.toLowerCase().includes("indonesia")) ||
    null
  );
}

export interface SpeakCallbacks {
  rate?: number;
  pitch?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onWordPulse?: (strength: number) => void;
  onError?: () => void;
}

let activeRunToken = 0;
let activeAudioEl: HTMLAudioElement | null = null;
let activeAudioUrl: string | null = null;
let activeAbort: AbortController | null = null;
let activeRaf = 0;
let sharedAudioCtx: AudioContext | null = null;

function cleanupAudioPlayback() {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf);
    activeRaf = 0;
  }
  if (activeAbort) {
    activeAbort.abort();
    activeAbort = null;
  }
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = "";
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (activeAudioUrl) {
    URL.revokeObjectURL(activeAudioUrl);
    activeAudioUrl = null;
  }
}

export function stopSpeaking(): void {
  activeRunToken += 1;
  cleanupAudioPlayback();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore synthesis cancel errors
    }
  }
}

function speakWithBrowserFallback(
  cleanText: string,
  runToken: number,
  callbacks: SpeakCallbacks
): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    callbacks.onError?.();
    callbacks.onEnd?.();
    return;
  }

  const chunks = splitIntoChunks(cleanText);
  if (chunks.length === 0) {
    callbacks.onEnd?.();
    return;
  }

  let chunkIndex = 0;
  let started = false;

  const speakNext = () => {
    if (runToken !== activeRunToken) return;
    if (chunkIndex >= chunks.length) {
      callbacks.onEnd?.();
      return;
    }

    const chunk = chunks[chunkIndex];
    const lang = detectChunkLang(chunk);
    const voice = pickBestVoice(lang);
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang || lang;
    if (voice) utterance.voice = voice;
    utterance.rate = callbacks.rate ?? (lang === "en-US" ? 0.98 : 1.0);
    utterance.pitch = callbacks.pitch ?? 1.02;

    utterance.onstart = () => {
      if (runToken !== activeRunToken) return;
      if (!started) {
        started = true;
        callbacks.onStart?.();
      }
      callbacks.onWordPulse?.(0.9);
    };

    utterance.onboundary = () => {
      if (runToken !== activeRunToken) return;
      callbacks.onWordPulse?.(0.55 + Math.random() * 0.45);
    };

    utterance.onend = () => {
      if (runToken !== activeRunToken) return;
      chunkIndex += 1;
      if (chunkIndex < chunks.length) {
        speakNext();
      } else {
        callbacks.onEnd?.();
      }
    };

    utterance.onerror = (event) => {
      if (runToken !== activeRunToken) return;
      if (event.error === "interrupted" || event.error === "canceled") return;
      callbacks.onError?.();
      callbacks.onEnd?.();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      callbacks.onError?.();
      callbacks.onEnd?.();
    }
  };

  speakNext();
}

export function speakIndonesian(
  rawText: string,
  callbacks: SpeakCallbacks = {}
): void {
  stopSpeaking();
  const runToken = activeRunToken;
  const cleanText = stripMarkdownForSpeech(rawText);
  if (!cleanText) {
    callbacks.onEnd?.();
    return;
  }

  // Try natural bilingual neural TTS via /api/tts first
  const abort = new AbortController();
  activeAbort = abort;

  (async () => {
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleanText.slice(0, 900), voice: "Kore" }),
        signal: abort.signal,
      });

      if (runToken !== activeRunToken) return;
      if (!response.ok) {
        throw new Error(`TTS HTTP ${response.status}`);
      }

      const blob = await response.blob();
      if (runToken !== activeRunToken || blob.size === 0) return;

      const url = URL.createObjectURL(blob);
      activeAudioUrl = url;

      const audio = new Audio(url);
      audio.playbackRate = callbacks.rate ?? 1.0;
      activeAudioEl = audio;

      // Wire Web Audio analyser for real-time lip-sync mouth movement
      let analyser: AnalyserNode | null = null;
      let dataArray: Uint8Array<ArrayBuffer> | null = null;
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          if (!sharedAudioCtx) {
            sharedAudioCtx = new AudioCtx();
          }
          if (sharedAudioCtx.state === "suspended") {
            sharedAudioCtx.resume().catch(() => {});
          }
          const src = sharedAudioCtx.createMediaElementSource(audio);
          analyser = sharedAudioCtx.createAnalyser();
          analyser.fftSize = 256;
          dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          src.connect(analyser);
          analyser.connect(sharedAudioCtx.destination);
        }
      } catch {
        analyser = null;
      }

      const pumpMouth = () => {
        if (runToken !== activeRunToken || !activeAudioEl || activeAudioEl.paused) {
          return;
        }
        if (analyser && dataArray) {
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const v = (dataArray[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArray.length);
          const strength = Math.min(1, Math.max(0.15, rms * 5.2));
          callbacks.onWordPulse?.(strength);
        } else {
          callbacks.onWordPulse?.(0.5 + Math.random() * 0.4);
        }
        activeRaf = requestAnimationFrame(pumpMouth);
      };

      audio.onplay = () => {
        if (runToken !== activeRunToken) return;
        callbacks.onStart?.();
        pumpMouth();
      };

      audio.onended = () => {
        if (runToken !== activeRunToken) return;
        cleanupAudioPlayback();
        callbacks.onEnd?.();
      };

      audio.onerror = () => {
        if (runToken !== activeRunToken) return;
        cleanupAudioPlayback();
        speakWithBrowserFallback(cleanText, runToken, callbacks);
      };

      await audio.play();
    } catch (err) {
      if (runToken !== activeRunToken) return;
      if ((err as { name?: string })?.name === "AbortError") return;
      cleanupAudioPlayback();
      // Gracefully fall back to smart bilingual browser TTS
      speakWithBrowserFallback(cleanText, runToken, callbacks);
    }
  })();
}
