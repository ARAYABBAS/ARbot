import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Mic,
  MicOff,
  Send,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { RobotScene } from "./components/RobotScene";
import { ChatPanel } from "./components/ChatPanel";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { AboutModal } from "./components/AboutModal";
import type {
  ChatMessage,
  ConversationSession,
  RobotMood,
  VoiceSettings,
} from "./types/chat";
import {
  createId,
  createNewSession,
  deriveSessionTitle,
  loadActiveSessionId,
  loadSessions,
  loadVoiceSettings,
  saveActiveSessionId,
  saveSessions,
  saveVoiceSettings,
} from "./utils/storage";
import {
  isTtsSupported,
  speakIndonesian,
  stopSpeaking,
} from "./utils/tts";

// Minimal typed interface for browser Web Speech Recognition API
interface SpeechRecognitionResultItem {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionResultItem;
}
interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}
interface SpeechRecognitionInstance extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
  onresult:
    | ((this: SpeechRecognitionInstance, ev: SpeechRecognitionEventLike) => void)
    | null;
  onerror:
    | ((
        this: SpeechRecognitionInstance,
        ev: SpeechRecognitionErrorEventLike
      ) => void)
    | null;
  onend: ((this: SpeechRecognitionInstance, ev: Event) => void) | null;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const MOOD_STATUS_LABEL: Record<RobotMood, string> = {
  idle: "Siap membantu",
  smile: "Halo! Senang bertemu Anda",
  listening: "Mendengarkan suara Anda...",
  thinking: "Sedang berpikir...",
  speaking: "AR-BOT sedang berbicara",
  error: "Koneksi sedang bermasalah",
};

export default function App() {
  const [sessions, setSessions] = useState<ConversationSession[]>(() =>
    loadSessions()
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(() =>
    loadActiveSessionId(loadSessions())
  );
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() =>
    loadVoiceSettings()
  );

  const [inputText, setInputText] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
    null
  );
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [moodOverride, setMoodOverride] = useState<RobotMood | null>(null);

  const [chatExpanded, setChatExpanded] = useState(true);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const speechPulseRef = useRef<number>(0);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const smileTimeoutRef = useRef<number | null>(null);
  const lastUserPromptRef = useRef<string>("");
  const sendMessageRef = useRef<(text: string) => void>(() => {});

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const ttsSupported = useMemo(() => isTtsSupported(), []);

  // Ensure activeSession always exists
  const activeSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) ?? sessions[0];
  }, [sessions, activeSessionId]);

  const messages = activeSession?.messages ?? [];

  // Derive AR-BOT's live expression from interaction state
  const currentMood: RobotMood = useMemo(() => {
    if (isListening) return "listening";
    if (isLoading) return "thinking";
    if (speakingMessageId) return "speaking";
    if (moodOverride) return moodOverride;
    return "idle";
  }, [isListening, isLoading, speakingMessageId, moodOverride]);

  // Persist sessions & active ID
  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    if (activeSession?.id) {
      saveActiveSessionId(activeSession.id);
    }
  }, [activeSession?.id]);

  useEffect(() => {
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  // Preload speechSynthesis voices early
  useEffect(() => {
    if (!ttsSupported) return;
    window.speechSynthesis.getVoices();
    const handleVoicesChanged = () => {
      window.speechSynthesis.getVoices();
    };
    window.speechSynthesis.addEventListener?.(
      "voiceschanged",
      handleVoicesChanged
    );
    return () => {
      window.speechSynthesis.removeEventListener?.(
        "voiceschanged",
        handleVoicesChanged
      );
      stopSpeaking();
      recognitionRef.current?.abort();
      abortRef.current?.abort();
      if (smileTimeoutRef.current) window.clearTimeout(smileTimeoutRef.current);
    };
  }, [ttsSupported]);

  const triggerTemporaryMood = useCallback((mood: RobotMood, ms = 2400) => {
    if (smileTimeoutRef.current) {
      window.clearTimeout(smileTimeoutRef.current);
    }
    setMoodOverride(mood);
    smileTimeoutRef.current = window.setTimeout(() => {
      setMoodOverride((prev) => (prev === mood ? null : prev));
    }, ms);
  }, []);

  const handleStopSpeaking = useCallback(() => {
    stopSpeaking();
    setSpeakingMessageId(null);
    speechPulseRef.current = 0;
  }, []);

  const handleSpeakMessage = useCallback(
    (msg: ChatMessage) => {
      if (!ttsSupported) {
        setVoiceNotice("Browser ini belum mendukung fitur pembacaan suara.");
        return;
      }
      setVoiceNotice(null);
      speakIndonesian(msg.content, {
        rate: voiceSettings.speechRate,
        pitch: 1.04,
        onStart: () => {
          setSpeakingMessageId(msg.id);
        },
        onWordPulse: (strength) => {
          speechPulseRef.current = strength;
        },
        onEnd: () => {
          setSpeakingMessageId(null);
          speechPulseRef.current = 0;
        },
        onError: () => {
          setSpeakingMessageId(null);
          speechPulseRef.current = 0;
          setVoiceNotice("Suara tidak dapat diputar di perangkat ini.");
        },
      });
    },
    [ttsSupported, voiceSettings.speechRate]
  );

  const updateSessionMessages = useCallback(
    (sessionId: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
      setSessions((prevSessions) => {
        const next = prevSessions.map((s) => {
          if (s.id !== sessionId) return s;
          const updatedMessages = updater(s.messages);
          return {
            ...s,
            messages: updatedMessages,
            title: deriveSessionTitle(updatedMessages),
            updatedAt: Date.now(),
          };
        });
        return next;
      });
    },
    []
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isLoading || !activeSession) return;

      // Stop active TTS or recording before starting a new reply
      handleStopSpeaking();
      if (isListening) {
        try {
          recognitionRef.current?.stop();
        } catch {
          // ignore
        }
        setIsListening(false);
        setInterimTranscript("");
      }

      setVoiceNotice(null);
      setInputText("");
      setChatExpanded(true);
      setMoodOverride(null);
      lastUserPromptRef.current = trimmed;

      const sessionId = activeSession.id;
      const userMsg: ChatMessage = {
        id: createId("msg"),
        role: "user",
        content: trimmed,
        timestamp: Date.now(),
      };

      const historyForApi = [
        ...activeSession.messages.filter((m) => !m.isError),
        userMsg,
      ].map((m) => ({
        role: m.role,
        content: m.content,
      }));

      updateSessionMessages(sessionId, (prev) => [...prev, userMsg]);
      setIsLoading(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const assistantMsgId = createId("msg");
      let createdAssistantBubble = false;
      let fullReply = "";

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: historyForApi, stream: true }),
          signal: controller.signal,
        });

        const contentType = response.headers.get("content-type") || "";

        if (!response.ok) {
          let errMsg =
            "Maaf, AR-BOT tidak dapat terhubung ke server AI saat ini. Silakan coba lagi.";
          if (contentType.includes("application/json")) {
            const errJson = (await response.json()) as { error?: string };
            if (errJson?.error) errMsg = errJson.error;
          }
          throw new Error(errMsg);
        }

        if (!response.body || !contentType.includes("text/event-stream")) {
          const data = (await response.json()) as {
            reply?: string;
            error?: string;
          };
          if (data.error) throw new Error(data.error);
          fullReply = data.reply?.trim() || "";
          if (!fullReply) {
            throw new Error(
              "AR-BOT belum menerima jawaban. Silakan coba kirim ulang."
            );
          }
          updateSessionMessages(sessionId, (prev) => [
            ...prev,
            {
              id: assistantMsgId,
              role: "assistant",
              content: fullReply,
              timestamp: Date.now(),
            },
          ]);
        } else {
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const frames = buffer.split("\n\n");
            buffer = frames.pop() || "";

            for (const frame of frames) {
              const lines = frame.split("\n");
              let eventName = "message";
              let dataRaw = "";

              for (const line of lines) {
                if (line.startsWith("event:")) {
                  eventName = line.slice(6).trim();
                } else if (line.startsWith("data:")) {
                  dataRaw += line.slice(5).trim();
                }
              }

              if (!dataRaw) continue;
              let payload: { text?: string; message?: string } = {};
              try {
                payload = JSON.parse(dataRaw);
              } catch {
                continue;
              }

              if (eventName === "delta" && payload.text) {
                fullReply += payload.text;
                if (!createdAssistantBubble) {
                  createdAssistantBubble = true;
                  setIsLoading(false);
                  updateSessionMessages(sessionId, (prev) => [
                    ...prev,
                    {
                      id: assistantMsgId,
                      role: "assistant",
                      content: fullReply,
                      timestamp: Date.now(),
                    },
                  ]);
                } else {
                  const snapshot = fullReply;
                  updateSessionMessages(sessionId, (prev) =>
                    prev.map((m) =>
                      m.id === assistantMsgId ? { ...m, content: snapshot } : m
                    )
                  );
                }
              } else if (eventName === "error") {
                throw new Error(
                  payload.message ||
                    "Terjadi kesalahan saat memproses jawaban AI."
                );
              }
            }
          }
        }

        setIsLoading(false);
        abortRef.current = null;

        if (!fullReply.trim()) {
          throw new Error(
            "Jawaban dari layanan AI kosong. Silakan ulangi pertanyaan Anda."
          );
        }

        const finalMsg: ChatMessage = {
          id: assistantMsgId,
          role: "assistant",
          content: fullReply.trim(),
          timestamp: Date.now(),
        };

        if (voiceSettings.autoSpeak && ttsSupported) {
          handleSpeakMessage(finalMsg);
        } else {
          triggerTemporaryMood("smile", 2200);
        }
      } catch (error) {
        setIsLoading(false);
        abortRef.current = null;

        if ((error as { name?: string })?.name === "AbortError") {
          return;
        }

        const errMessage =
          error instanceof Error && error.message
            ? error.message
            : "Koneksi gagal. Periksa jaringan internet Anda lalu coba lagi.";

        updateSessionMessages(sessionId, (prev) => [
          ...prev.filter((m) => m.id !== assistantMsgId),
          {
            id: createId("err"),
            role: "assistant",
            content: errMessage,
            timestamp: Date.now(),
            isError: true,
          },
        ]);
        triggerTemporaryMood("error", 3800);
      }
    },
    [
      activeSession,
      handleSpeakMessage,
      handleStopSpeaking,
      isListening,
      isLoading,
      triggerTemporaryMood,
      ttsSupported,
      updateSessionMessages,
      voiceSettings.autoSpeak,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsLoading(false);
  };

  const handleRetryLast = () => {
    if (!lastUserPromptRef.current || !activeSession) return;
    // Remove trailing error bubble before retrying
    updateSessionMessages(activeSession.id, (prev) => {
      const next = [...prev];
      if (next.length && next[next.length - 1].isError) {
        next.pop();
      }
      if (
        next.length &&
        next[next.length - 1].role === "user" &&
        next[next.length - 1].content === lastUserPromptRef.current
      ) {
        next.pop();
      }
      return next;
    });
    window.setTimeout(() => {
      sendMessageRef.current(lastUserPromptRef.current);
    }, 30);
  };

  const toggleMicrophone = () => {
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceNotice(
        "Browser ini belum mendukung pengenalan suara otomatis. Silakan gunakan Google Chrome atau Edge, atau ketik langsung di kolom chat."
      );
      inputRef.current?.focus();
      return;
    }

    handleStopSpeaking();
    setVoiceNotice(null);
    setInterimTranscript("");

    try {
      const recognition = new Ctor();
      recognition.lang = voiceSettings.micLang;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let finalCaptured = "";

      recognition.onstart = () => {
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const transcript = res[0]?.transcript || "";
          if (res.isFinal) {
            finalCaptured = `${finalCaptured} ${transcript}`.trim();
          } else {
            interim += transcript;
          }
        }
        setInterimTranscript((finalCaptured + " " + interim).trim());
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        setInterimTranscript("");
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceNotice(
            "Izin mikrofon ditolak. Mohon izinkan akses mikrofon pada pengaturan browser Anda."
          );
        } else if (event.error === "no-speech") {
          setVoiceNotice(
            "Suara belum terdengar. Coba tekan mikrofon lagi dan bicara lebih dekat."
          );
        } else if (event.error !== "aborted") {
          setVoiceNotice(
            "Pengenalan suara sedang mengalami kendala. Silakan coba lagi atau ketik pesan Anda."
          );
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        const textToSend = finalCaptured.trim();
        setInterimTranscript("");
        if (textToSend) {
          setInputText(textToSend);
          // Automatically submit recognized speech to AR-BOT
          sendMessageRef.current(textToSend);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceNotice(
        "Tidak dapat memulai mikrofon. Pastikan tidak ada aplikasi lain yang menggunakannya."
      );
    }
  };

  const handleNewSession = () => {
    handleStopSpeaking();
    handleStopGeneration();
    const fresh = createNewSession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
    setChatExpanded(true);
    setVoiceNotice(null);
    triggerTemporaryMood("smile", 1800);
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const fresh = createNewSession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(remaining[0].id);
      }
      return remaining;
    });
  };

  const handleRobotTap = () => {
    triggerTemporaryMood("smile", 2000);
  };

  const handleComposerKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (inputText.trim() && !isLoading) {
        sendMessage(inputText);
      }
    }
  };

  // Dynamic height proportions so AR-BOT stays majestically centered on all screens
  const robotStageClass = chatExpanded
    ? "h-[36vh] min-h-[220px] max-h-[410px] sm:h-[40vh] lg:h-[44vh]"
    : "flex-1 min-h-[56vh]";

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[radial-gradient(circle_at_50%_18%,#FFFFFF_0%,#EDF3FF_44%,#EFEAFF_86%,#F5F8FF_100%)] text-[#0F172A]">
      {/* Clean 3-zone Top Navigation Bar */}
      <header className="relative z-20 flex h-14 shrink-0 items-center justify-between gap-4 sm:gap-8 border-b border-[#E2E8F5]/90 bg-[#FFFFFF]/92 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          type="button"
          onClick={handleRobotTap}
          className="font-display text-lg font-bold tracking-tight text-[#0F172A] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          AR-BOT
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="flex items-center gap-4 sm:gap-6 text-sm font-medium text-[#475569]">
          <button
            type="button"
            onClick={() => setChatExpanded(true)}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              chatExpanded
                ? "text-[#2563EB]"
                : "hover:text-[#0F172A]"
            }`}
          >
            Asisten
          </button>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Riwayat
          </button>
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tentang
          </button>
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleNewSession}
            className="rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] px-3.5 py-2 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Obrolan Baru
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative flex min-h-0 flex-1 flex-col">
        {/* Centered 3D Robot Hero Stage */}
        <section
          className={`relative w-full shrink-0 transition-all duration-300 ${robotStageClass}`}
          aria-label="Karakter 3D AR-BOT"
        >
          <RobotScene
            mood={currentMood}
            speechPulseRef={speechPulseRef}
            onRobotTap={handleRobotTap}
          />

          {/* Subtle unboxed mood label beneath robot */}
          <div className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-0.5 text-center">
            <span
              className={`text-xs font-medium tracking-wide transition-colors ${
                currentMood === "listening"
                  ? "text-[#0891B2]"
                  : currentMood === "thinking"
                  ? "text-[#7C3AED]"
                  : currentMood === "error"
                  ? "text-[#B45309]"
                  : "text-[#475569]"
              }`}
            >
              {MOOD_STATUS_LABEL[currentMood]}
            </span>
          </div>

          {/* Toggle button to expand/collapse conversation panel */}
          <button
            type="button"
            onClick={() => setChatExpanded((prev) => !prev)}
            className="absolute bottom-2 right-3 sm:right-6 inline-flex items-center gap-1 rounded-lg border border-[#DCE5F5] bg-white/95 px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:border-[#BFDBFE] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            aria-label={chatExpanded ? "Perluas tampilan robot" : "Tampilkan obrolan"}
          >
            {chatExpanded ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Fokus 3D</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Tampilkan Chat</span>
              </>
            )}
          </button>
        </section>

        {/* Scrollable Conversation History Stream */}
        {chatExpanded && (
          <section
            className="relative flex min-h-0 flex-1 flex-col border-t border-[#E2E8F5]/80 bg-[#F8FAFF]/92"
            aria-label="Percakapan dengan AR-BOT"
          >
            <ChatPanel
              messages={messages}
              isLoading={isLoading}
              speakingMessageId={speakingMessageId}
              onSpeakMessage={handleSpeakMessage}
              onStopSpeaking={handleStopSpeaking}
              onStarterSelect={(prompt) => sendMessage(prompt)}
              onRetryLast={handleRetryLast}
            />
          </section>
        )}

        {/* Unified Bottom Voice & Chat Composer Dock */}
        <footer className="relative z-10 shrink-0 border-t border-[#E2E8F5] bg-white px-3 sm:px-6 pt-2.5 pb-3 sm:pb-4">
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
            {/* Live Speech Recognition Transcript Bar */}
            {isListening && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#A5F3FC] bg-[#ECFEFF] px-3.5 py-2 text-sm text-[#155E75]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex items-end gap-0.5 h-4 shrink-0" aria-hidden="true">
                    <span
                      className="ar-bar w-1 h-2.5 rounded-full bg-[#06B6D4]"
                      style={{ animationDelay: "0ms" }}
                    />
                    <span
                      className="ar-bar w-1 h-4 rounded-full bg-[#0284C7]"
                      style={{ animationDelay: "120ms" }}
                    />
                    <span
                      className="ar-bar w-1 h-3 rounded-full bg-[#2563EB]"
                      style={{ animationDelay: "240ms" }}
                    />
                    <span
                      className="ar-bar w-1 h-3.5 rounded-full bg-[#7C3AED]"
                      style={{ animationDelay: "360ms" }}
                    />
                  </div>
                  <p className="truncate font-medium">
                    {interimTranscript || "Silakan bicara dalam bahasa Indonesia..."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleMicrophone}
                  className="text-xs font-semibold text-[#0E7490] hover:text-[#164E63] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Selesai
                </button>
              </div>
            )}

            {/* Voice warning / fallback message */}
            {voiceNotice && !isListening && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2 text-xs text-[#92400E]">
                <span>{voiceNotice}</span>
                <button
                  type="button"
                  onClick={() => setVoiceNotice(null)}
                  className="font-semibold hover:text-[#78350F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            )}

            {/* Voice controls row: Auto-Speak toggle & Stop Speech */}
            <div className="flex items-center justify-between gap-2 px-0.5 text-xs">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setVoiceSettings((prev) => ({
                      ...prev,
                      autoSpeak: !prev.autoSpeak,
                    }))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    voiceSettings.autoSpeak
                      ? "bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]"
                      : "bg-[#F8FAFC] text-[#64748B] border border-[#E2E8F5] hover:text-[#0F172A]"
                  }`}
                  aria-pressed={voiceSettings.autoSpeak}
                >
                  {voiceSettings.autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  <span>
                    Suara Otomatis: {voiceSettings.autoSpeak ? "Aktif" : "Nonaktif"}
                  </span>
                </button>

                {speakingMessageId && (
                  <button
                    type="button"
                    onClick={handleStopSpeaking}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-[#F5F3FF] px-2.5 py-1.5 font-medium text-[#6D28D9] hover:bg-[#EDE9FE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square className="h-3 w-3 fill-current" />
                    <span>Hentikan Suara</span>
                  </button>
                )}
              </div>

              {/* Interactive ID / EN microphone language switch */}
              <div
                className="flex items-center gap-0.5 rounded-lg bg-[#F1F5F9] p-0.5 border border-[#E2E8F5]"
                role="group"
                aria-label="Bahasa mikrofon"
              >
                <button
                  type="button"
                  onClick={() =>
                    setVoiceSettings((prev) => ({ ...prev, micLang: "id-ID" }))
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    voiceSettings.micLang === "id-ID"
                      ? "bg-white text-[#2563EB] shadow-sm"
                      : "text-[#64748B] hover:text-[#0F172A]"
                  }`}
                  aria-pressed={voiceSettings.micLang === "id-ID"}
                  title="Rekam suara dalam Bahasa Indonesia"
                >
                  Mic ID
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setVoiceSettings((prev) => ({ ...prev, micLang: "en-US" }))
                  }
                  className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    voiceSettings.micLang === "en-US"
                      ? "bg-white text-[#7C3AED] shadow-sm"
                      : "text-[#64748B] hover:text-[#0F172A]"
                  }`}
                  aria-pressed={voiceSettings.micLang === "en-US"}
                  title="Rekam suara dalam Bahasa Inggris (latihan percakapan)"
                >
                  Mic EN
                </button>
              </div>
            </div>

            {/* Composer Input Row */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (inputText.trim() && !isLoading) {
                  sendMessage(inputText);
                }
              }}
              className="flex items-end gap-2 rounded-2xl border border-[#D7E2F4] bg-[#F8FAFF] p-1.5 focus-within:border-[#2563EB] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#2563EB]/15 transition-colors"
            >
              {/* Microphone Button */}
              <button
                type="button"
                onClick={toggleMicrophone}
                className={`flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  isListening
                    ? "bg-[#0891B2] text-white shadow-[0_0_0_4px_rgba(6,182,212,0.2)]"
                    : speechSupported
                    ? "bg-white text-[#2563EB] border border-[#DCE5F5] hover:bg-[#EFF6FF]"
                    : "bg-[#F1F5F9] text-[#94A3B8] border border-[#E2E8F5]"
                }`}
                aria-label={
                  isListening ? "Hentikan rekaman suara" : "Bicara ke AR-BOT"
                }
                title={
                  speechSupported
                    ? isListening
                      ? "Hentikan rekaman"
                      : "Bicara (Bahasa Indonesia)"
                    : "Pengenalan suara tidak didukung browser ini"
                }
              >
                {isListening ? (
                  <MicOff className="h-5 w-5" />
                ) : (
                  <Mic className="h-5 w-5" />
                )}
              </button>

              {/* Text Input */}
              <textarea
                ref={inputRef}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                rows={1}
                placeholder="Ketik pertanyaan untuk AR-BOT..."
                className="max-h-28 min-h-[40px] sm:min-h-[44px] flex-1 resize-none bg-transparent px-2 py-2.5 text-[15px] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
                disabled={isLoading}
              />

              {/* Send or Stop Generation Button */}
              {isLoading ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white transition-colors cursor-pointer"
                  aria-label="Hentikan jawaban"
                  title="Hentikan jawaban"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!inputText.trim()}
                  className="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-[#CBD5E1] disabled:cursor-not-allowed text-white transition-colors cursor-pointer"
                  aria-label="Kirim pesan"
                  title="Kirim pesan"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </footer>
      </main>

      {/* Slide-over Conversation History Drawer */}
      <HistoryDrawer
        open={historyOpen}
        sessions={sessions}
        activeSessionId={activeSession?.id || ""}
        onClose={() => setHistoryOpen(false)}
        onSelectSession={(id) => {
          handleStopSpeaking();
          setActiveSessionId(id);
          setChatExpanded(true);
        }}
        onDeleteSession={handleDeleteSession}
        onNewSession={handleNewSession}
      />

      {/* About AR-BOT Modal */}
      <AboutModal
        open={aboutOpen}
        speechSupported={speechSupported}
        onClose={() => setAboutOpen(false)}
      />
    </div>
  );
}
