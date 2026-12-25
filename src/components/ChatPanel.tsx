import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Check, Copy, RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { ChatMessage } from "../types/chat";
import { STARTER_PROMPTS } from "../types/chat";
import { formatTime } from "../utils/storage";

interface ChatPanelProps {
  messages: ChatMessage[];
  isLoading: boolean;
  speakingMessageId: string | null;
  onSpeakMessage: (message: ChatMessage) => void;
  onStopSpeaking: () => void;
  onStarterSelect: (prompt: string) => void;
  onRetryLast: () => void;
}

export function ChatPanel({
  messages,
  isLoading,
  speakingMessageId,
  onSpeakMessage,
  onStopSpeaking,
  onStarterSelect,
  onRetryLast,
}: ChatPanelProps) {
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const hasUserMessages = messages.some((m) => m.role === "user");

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isLoading]);

  const handleCopy = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="ar-scroll flex-1 overflow-y-auto px-4 sm:px-6 py-4">
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pb-2">
        {messages.map((msg) => {
          const isUser = msg.role === "user";
          const isThisSpeaking = speakingMessageId === msg.id;

          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
            >
              <div
                className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                  isUser
                    ? "bg-[#2563EB] text-white shadow-[0_8px_24px_rgba(37,99,235,0.2)] rounded-br-md"
                    : msg.isError
                    ? "bg-[#FFFBEB] text-[#92400E] border border-[#FDE68A] rounded-bl-md"
                    : "bg-white text-[#0F172A] border border-[#E2E8F5] shadow-[0_4px_18px_rgba(15,23,42,0.04)] rounded-bl-md"
                }`}
              >
                {isUser ? (
                  <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                ) : (
                  <div className="ar-markdown break-words">
                    <ReactMarkdown>{msg.content}</ReactMarkdown>
                  </div>
                )}

                {msg.isError && (
                  <button
                    type="button"
                    onClick={onRetryLast}
                    className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-[#92400E] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#78350F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Coba lagi
                  </button>
                )}
              </div>

              {/* Clean unboxed metadata & action row */}
              <div
                className={`mt-1.5 flex items-center gap-3 px-1 text-xs text-[#64748B] ${
                  isUser ? "flex-row-reverse" : "flex-row"
                }`}
              >
                <span className="tabular-nums">
                  {isUser ? "Anda" : "AR-BOT"} · {formatTime(msg.timestamp)}
                </span>

                {!isUser && !msg.isError && msg.content.trim().length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        isThisSpeaking ? onStopSpeaking() : onSpeakMessage(msg)
                      }
                      className="inline-flex items-center gap-1 text-[#475569] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      aria-label={isThisSpeaking ? "Hentikan suara" : "Bacakan jawaban"}
                    >
                      {isThisSpeaking ? (
                        <>
                          <VolumeX className="h-3.5 w-3.5 text-[#7C3AED]" />
                          <span className="text-[#7C3AED] font-medium">Hentikan</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" />
                          <span>Bacakan</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(msg)}
                      className="inline-flex items-center gap-1 text-[#475569] hover:text-[#2563EB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      aria-label="Salin teks"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#2563EB]" />
                          <span className="text-[#2563EB] font-medium">Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Salin</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}

        {/* Thinking loading indicator */}
        {isLoading && (
          <div className="flex flex-col items-start">
            <div className="inline-flex items-center gap-3 rounded-2xl rounded-bl-md bg-white border border-[#E2E8F5] px-4 py-3 text-sm text-[#52607A] shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
              <div className="flex items-end gap-1 h-4" aria-hidden="true">
                <span
                  className="ar-bar w-1 h-3 rounded-full bg-[#2563EB]"
                  style={{ animationDelay: "0ms" }}
                />
                <span
                  className="ar-bar w-1 h-4 rounded-full bg-[#4F46E5]"
                  style={{ animationDelay: "160ms" }}
                />
                <span
                  className="ar-bar w-1 h-3 rounded-full bg-[#7C3AED]"
                  style={{ animationDelay: "320ms" }}
                />
              </div>
              <span>AR-BOT sedang berpikir...</span>
            </div>
          </div>
        )}

        {/* Starter suggestions shown on fresh conversation */}
        {!hasUserMessages && !isLoading && (
          <div className="pt-1">
            <p className="mb-2 px-1 text-xs font-medium text-[#64748B]">
              Coba tanyakan:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onStarterSelect(prompt)}
                  className="text-left rounded-xl bg-white hover:bg-[#EFF6FF] border border-[#E2E8F5] hover:border-[#BFDBFE] px-3.5 py-2.5 text-[13.5px] leading-snug text-[#1E293B] transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        <div ref={scrollEndRef} />
      </div>
    </div>
  );
}
