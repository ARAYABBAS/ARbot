import {
  ChatMessage,
  ConversationSession,
  INITIAL_GREETING,
  VoiceSettings,
} from "../types/chat";

const SESSIONS_KEY = "arbot_sessions_v1";
const ACTIVE_SESSION_KEY = "arbot_active_session_v1";
const VOICE_SETTINGS_KEY = "arbot_voice_settings_v1";

export function createId(prefix = "id"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createGreetingMessage(): ChatMessage {
  return {
    id: createId("msg"),
    role: "assistant",
    content: INITIAL_GREETING,
    timestamp: Date.now(),
  };
}

export function createNewSession(): ConversationSession {
  const now = Date.now();
  return {
    id: createId("chat"),
    title: "Percakapan Baru",
    messages: [createGreetingMessage()],
    createdAt: now,
    updatedAt: now,
  };
}

export function deriveSessionTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user" && m.content.trim());
  if (!firstUser) return "Percakapan Baru";
  const cleaned = firstUser.content.trim().replace(/\s+/g, " ");
  return cleaned.length > 42 ? `${cleaned.slice(0, 42)}…` : cleaned;
}

export function loadSessions(): ConversationSession[] {
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [createNewSession()];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createNewSession()];
    }
    const valid = parsed.filter(
      (s): s is ConversationSession =>
        Boolean(s) &&
        typeof s === "object" &&
        typeof (s as ConversationSession).id === "string" &&
        Array.isArray((s as ConversationSession).messages)
    );
    return valid.length > 0 ? valid : [createNewSession()];
  } catch {
    return [createNewSession()];
  }
}

export function saveSessions(sessions: ConversationSession[]): void {
  try {
    // Keep latest 30 sessions so localStorage stays lightweight
    window.localStorage.setItem(
      SESSIONS_KEY,
      JSON.stringify(sessions.slice(0, 30))
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadActiveSessionId(sessions: ConversationSession[]): string {
  try {
    const saved = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    if (saved && sessions.some((s) => s.id === saved)) return saved;
  } catch {
    // ignore
  }
  return sessions[0]?.id ?? "";
}

export function saveActiveSessionId(id: string): void {
  try {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, id);
  } catch {
    // ignore
  }
}

export function loadVoiceSettings(): VoiceSettings {
  const defaults: VoiceSettings = {
    autoSpeak: true,
    speechRate: 1.0,
    micLang: "id-ID",
  };
  try {
    const raw = window.localStorage.getItem(VOICE_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      autoSpeak:
        typeof parsed.autoSpeak === "boolean"
          ? parsed.autoSpeak
          : defaults.autoSpeak,
      speechRate:
        typeof parsed.speechRate === "number" &&
        parsed.speechRate >= 0.7 &&
        parsed.speechRate <= 1.4
          ? parsed.speechRate
          : defaults.speechRate,
      micLang:
        parsed.micLang === "en-US" || parsed.micLang === "id-ID"
          ? parsed.micLang
          : defaults.micLang,
    };
  } catch {
    return defaults;
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  try {
    window.localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function formatTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}

export function formatSessionDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(timestamp));
  } catch {
    return "";
  }
}
