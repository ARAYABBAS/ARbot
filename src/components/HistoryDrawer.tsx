import { MessageSquare, Plus, Trash2, X } from "lucide-react";
import type { ConversationSession } from "../types/chat";
import { formatSessionDate } from "../utils/storage";

interface HistoryDrawerProps {
  open: boolean;
  sessions: ConversationSession[];
  activeSessionId: string;
  onClose: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onNewSession: () => void;
}

export function HistoryDrawer({
  open,
  sessions,
  activeSessionId,
  onClose,
  onSelectSession,
  onDeleteSession,
  onNewSession,
}: HistoryDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/25"
      role="dialog"
      aria-modal="true"
      aria-label="Riwayat percakapan"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-sm flex-col bg-white border-l border-[#E2E8F5] shadow-[0_0_48px_rgba(15,23,42,0.14)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F5] px-5 py-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Riwayat Percakapan
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
              {sessions.length} sesi tersimpan di perangkat ini
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors cursor-pointer"
            aria-label="Tutup riwayat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 border-b border-[#EEF2F9]">
          <button
            type="button"
            onClick={() => {
              onNewSession();
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-4 py-2.5 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Obrolan Baru
          </button>
        </div>

        <div className="ar-scroll flex-1 overflow-y-auto p-3 space-y-1.5">
          {sessions.map((session) => {
            const isActive = session.id === activeSessionId;
            const userMsgCount = session.messages.filter(
              (m) => m.role === "user"
            ).length;

            return (
              <div
                key={session.id}
                className={`group flex items-center gap-2 rounded-xl border px-3.5 py-3 transition-colors ${
                  isActive
                    ? "bg-[#EFF6FF] border-[#BFDBFE]"
                    : "bg-white border-transparent hover:bg-[#F8FAFF] hover:border-[#E2E8F5]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    onClose();
                  }}
                  className="flex flex-1 min-w-0 items-start gap-3 text-left cursor-pointer"
                >
                  <MessageSquare
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      isActive ? "text-[#2563EB]" : "text-[#94A3B8]"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-medium ${
                        isActive ? "text-[#1E3A8A]" : "text-[#0F172A]"
                      }`}
                    >
                      {session.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[#64748B] tabular-nums">
                      {formatSessionDate(session.updatedAt)} · {userMsgCount} tanya
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onDeleteSession(session.id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#FEE2E2] hover:text-[#DC2626] transition-colors cursor-pointer"
                  aria-label={`Hapus percakapan ${session.title}`}
                  title="Hapus sesi"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
