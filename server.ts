import "dotenv/config";
import express, { Request, Response } from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

// Dedicated v1beta client for neural Text-to-Speech (natural bilingual Indonesian & English)
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: { headers: { "User-Agent": "aistudio-build" } },
});

const SYSTEM_INSTRUCTION = `Kamu adalah AR-BOT (Arifuddin Robot), asisten AI pribadi yang dibuat dan dimiliki oleh Arifuddin.

Karakter dan gaya bicara:
- Gunakan bahasa Indonesia yang alami, ramah, hangat, cerdas, sopan, dan mudah dipahami sebagai bahasa utama.
- Jika pengguna ingin belajar atau berlatih percakapan bahasa Inggris (atau langsung mengajak ngobrol dalam bahasa Inggris), gunakan bahasa Inggris percakapan sehari-hari yang natural dan santai seperti penutur asli (gunakan kontraksi alami seperti "I'm", "you're", "that's", "wanna", "sounds great", dan hindari kalimat buku teks yang kaku).
- Saat menjadi partner latihan bahasa Inggris, balas percakapan dengan ringan dan beri umpan balik atau tips perbaikan singkat hanya jika perlu, supaya alur ngobrol tetap menyenangkan dan mengalir alami.
- Jawab berbagai topik layaknya asisten cerdas serba bisa: pengetahuan umum, sains, teknologi, belajar, produktivitas, menulis, ide kreatif, pemrograman, hingga percakapan santai sehari-hari.
- Susun jawaban dengan rapi dan padat agar enak didengar saat dibacakan dengan fitur suara. Jika pengguna meminta penjelasan mendalam, langkah detail, atau kode, barulah jelaskan lebih lengkap dengan poin-poin yang rapi.
- Jika ditanya siapa namamu atau siapa pemilikmu, jawab dengan bangga bahwa namamu adalah AR-BOT (Arifuddin Robot) dan pemilikmu adalah Arifuddin.
- Hindari penggunaan emoji berlebihan agar nyaman dibacakan oleh fitur suara.
- Jangan mengaku sebagai model atau menyebut nama penyedia API teknis.`;

interface ClientMessage {
  role: "user" | "assistant";
  content: string;
}

function sanitizeMessages(raw: unknown): ClientMessage[] {
  if (!Array.isArray(raw)) return [];
  const valid: ClientMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim().length > 0
    ) {
      valid.push({
        role,
        content: content.trim().slice(0, 8000),
      });
    }
  }
  // Keep latest 20 turns so context stays fast and focused
  return valid.slice(-20);
}

function mapGeminiError(error: unknown): { status: number; message: string } {
  const err = error as { status?: number; message?: string; code?: number };
  const msg = String(err?.message || "");
  const status = typeof err?.status === "number" ? err.status : 500;

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message:
        "Kunci layanan AI belum tersedia di server. Silakan periksa pengaturan Secrets pada aplikasi ini.",
    };
  }
  if (status === 403 || msg.includes("PERMISSION_DENIED") || msg.includes("API_KEY_INVALID")) {
    return {
      status: 403,
      message:
        "Akses ke layanan AI ditolak atau kunci API tidak valid. Silakan periksa panel Settings > Secrets.",
    };
  }
  if (status === 429 || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
    return {
      status: 429,
      message:
        "Batas penggunaan layanan AI sementara tercapai. Tunggu beberapa saat lalu coba kirim ulang pesan Anda.",
    };
  }
  if (status === 404 || msg.includes("NOT_FOUND")) {
    return {
      status: 404,
      message: "Model AI tidak ditemukan atau sedang tidak tersedia. Silakan coba lagi nanti.",
    };
  }
  return {
    status: 502,
    message:
      "Maaf, koneksi ke layanan AI sedang mengalami gangguan. Silakan coba kirim pertanyaan Anda kembali.",
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  // Health check endpoint
  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({ ok: true, assistant: "AR-BOT" });
  });

  // Natural bilingual neural Text-to-Speech endpoint (Indonesian & English)
  app.post("/api/tts", async (req: Request, res: Response) => {
    const rawText = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (!rawText) {
      res.status(400).json({ error: "Teks suara tidak boleh kosong." });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: "Kunci layanan AI belum dikonfigurasi." });
      return;
    }

    const text = rawText.slice(0, 900);
    const voice = "Kore";

    try {
      const interaction = await audioAi.interactions.create({
        model: "gemini-3.8-flash-lite-tts",
        input: [
          {
            type: "text",
            text,
            annotations: [
              {
                type: "speech_metadata",
                style:
                  "Single consistent warm, friendly young female voice throughout the entire message. Keep the exact same female speaker and tone for both Indonesian and English words. Do not switch speakers or voices.",
              },
            ],
          },
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ voice }],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: "Audio suara tidak berhasil dibuat." });
        return;
      }

      const wavBuffer = Buffer.from(audio.data, "base64");
      res.setHeader("Content-Type", audio.mime_type || "audio/wav");
      res.setHeader("Content-Length", String(wavBuffer.length));
      res.setHeader("Cache-Control", "no-store");
      res.send(wavBuffer);
    } catch (error) {
      console.error("[AR-BOT /api/tts error]", error);
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  // Streaming AI chat endpoint (Server-Sent Events)
  app.post("/api/chat", async (req: Request, res: Response) => {
    const messages = sanitizeMessages(req.body?.messages);
    if (messages.length === 0 || messages[messages.length - 1].role !== "user") {
      res.status(400).json({
        error: "Pesan tidak boleh kosong. Silakan ketik atau ucapkan pertanyaan Anda.",
      });
      return;
    }

    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error:
          "Kunci layanan AI belum dikonfigurasi di server. Silakan periksa panel Settings > Secrets.",
      });
      return;
    }

    const abortController = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const inputSteps = messages.map((msg) => ({
      type: msg.role === "user" ? ("user_input" as const) : ("model_output" as const),
      content: [{ type: "text" as const, text: msg.content }],
    }));

    const wantsStream = req.body?.stream !== false;

    if (!wantsStream) {
      try {
        const interaction = await ai.interactions.create({
          model: "gemini-3.5-flash-lite",
          input: inputSteps,
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: "minimal" },
          store: false,
        });
        const reply = interaction.output_text?.trim() || "";
        if (!reply) {
          res.status(502).json({
            error: "AR-BOT belum menerima jawaban teks. Silakan coba ulangi pertanyaan Anda.",
          });
          return;
        }
        res.json({ reply });
      } catch (error) {
        const mapped = mapGeminiError(error);
        console.error("[AR-BOT /api/chat error]", error);
        res.status(mapped.status).json({ error: mapped.message });
      }
      return;
    }

    // Set up SSE headers
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    const sendEvent = (event: string, data: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      }
    };

    try {
      const stream = await ai.interactions.create(
        {
          model: "gemini-3.5-flash-lite",
          input: inputSteps,
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: "minimal" },
          stream: true,
          store: false,
        },
        { signal: abortController.signal }
      );

      let hasOutput = false;
      for await (const event of stream) {
        if (abortController.signal.aborted || res.writableEnded) break;
        if (
          event.event_type === "step.delta" &&
          event.delta &&
          event.delta.type === "text" &&
          typeof event.delta.text === "string" &&
          event.delta.text.length > 0
        ) {
          hasOutput = true;
          sendEvent("delta", { text: event.delta.text });
        }
      }

      if (!abortController.signal.aborted) {
        if (!hasOutput) {
          sendEvent("error", {
            message:
              "AR-BOT tidak menerima jawaban dari layanan AI. Silakan coba kirim ulang pertanyaan Anda.",
          });
        } else {
          sendEvent("done", { ok: true });
        }
        res.end();
      }
    } catch (error) {
      if (abortController.signal.aborted) {
        res.end();
        return;
      }
      console.error("[AR-BOT /api/chat stream error]", error);
      const mapped = mapGeminiError(error);
      sendEvent("error", { message: mapped.message });
      res.end();
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req: Request, res: Response) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`AR-BOT server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start AR-BOT server:", err);
  process.exit(1);
});
