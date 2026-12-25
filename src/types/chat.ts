export type RobotMood =
  | "idle"
  | "listening"
  | "thinking"
  | "speaking"
  | "smile"
  | "error";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  isError?: boolean;
}

export interface ConversationSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface VoiceSettings {
  autoSpeak: boolean;
  speechRate: number;
  micLang: "id-ID" | "en-US";
}

export const INITIAL_GREETING =
  "Halo! Saya AR-BOT, asisten AI pribadi Anda. Ada yang bisa saya bantu hari ini?";

export const STARTER_PROMPTS = [
  "Jelaskan apa itu kecerdasan buatan dengan bahasa sederhana",
  "Buatkan rencana belajar bahasa Inggris 15 menit sehari",
  "Apa perbedaan cuaca dan iklim?",
  "Siapa namamu dan siapa pemilikmu?",
];
