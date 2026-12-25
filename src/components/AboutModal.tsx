import { X } from "lucide-react";

interface AboutModalProps {
  open: boolean;
  speechSupported: boolean;
  onClose: () => void;
}

export function AboutModal({
  open,
  speechSupported,
  onClose,
}: AboutModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/28 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Tentang AR-BOT"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white border border-[#E2E8F5] shadow-[0_24px_64px_rgba(15,23,42,0.16)] p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0F172A]">
              AR-BOT
            </h2>
            <p className="text-sm text-[#64748B] mt-0.5">
              Arifuddin Robot · Asisten AI Pribadi
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors cursor-pointer"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 space-y-3.5 text-[14.5px] leading-relaxed text-[#334155]">
          <p>
            AR-BOT adalah robot asisten AI pribadi milik{" "}
            <strong className="font-semibold text-[#0F172A]">Arifuddin</strong>{" "}
            yang dirancang ramah, cerdas, dan ekspresif dalam bahasa Indonesia.
          </p>
          <p>
            Anda dapat berinteraksi melalui teks maupun suara (bahasa Indonesia),
            menekan karakter 3D untuk menyapa, serta menyimpan riwayat obrolan
            secara otomatis di perangkat Anda.
          </p>

          <div className="border-t border-[#EEF2F9] pt-3.5 space-y-1.5 text-xs text-[#64748B]">
            <p>
              Pengenalan suara (mikrofon):{" "}
              <span className="font-medium text-[#0F172A]">
                {speechSupported
                  ? "Didukung oleh browser ini (id-ID)"
                  : "Tidak didukung browser ini — gunakan kolom teks"}
              </span>
            </p>
            <p>
              Tip: Untuk hasil suara terbaik, gunakan Chrome atau Edge dan aktifkan
              tombol Suara Otomatis di bawah layar.
            </p>
          </div>
        </div>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Mengerti
          </button>
        </div>
      </div>
    </div>
  );
}
