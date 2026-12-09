import express from "express";
import multer from "multer";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { fetch, Agent } from "undici";
import dns from "node:dns";

// Paksa Node.js pakai Google DNS (8.8.8.8) agar bypass blokir ISP
dns.setDefaultResultOrder("ipv4first");
const agent = new Agent({
  connect: { lookup: (hostname, opts, cb) => dns.lookup(hostname, { ...opts, family: 4 }, cb) }
});

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Model Hugging Face yang dipakai untuk deteksi gambar AI
const HF_MODEL = "umm-maybe/AI-image-detector";
const HF_API_URL = `https://api-inference.huggingface.co/models/${HF_MODEL}`;
const HF_API_KEY = process.env.HUGGINGFACE_API_KEY;

// Untuk mendapatkan __dirname di ES Module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Middleware ─────────────────────────────────────────
app.use(cors({
  origin: "http://localhost:5173",
  methods: ["GET", "POST"],
}));

app.use(express.json());

// ─── Konfigurasi Multer ──────────────────────────────────
const uploadDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});

const fileFilter = (req, file, cb) => {
  const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error("Hanya file JPG, PNG, dan WEBP yang diizinkan."), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 10 * 1024 * 1024 }, // Maks 10 MB
});

// ─── Fungsi: Kirim gambar ke Hugging Face API ────────────
async function detectWithHuggingFace(filePath) {
  // Baca file gambar sebagai binary
  const imageBuffer = fs.readFileSync(filePath);

  const response = await fetch(HF_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${HF_API_KEY}`,
      "Content-Type": "application/octet-stream",
    },
    body: imageBuffer,
    dispatcher: agent, // Pakai agent dengan Google DNS
  });

  // Jika model masih loading (cold start), HF mengembalikan 503
  if (response.status === 503) {
    const errorData = await response.json();
    const waitTime = errorData.estimated_time || 20;
    throw new Error(`MODEL_LOADING:${Math.ceil(waitTime)}`);
  }

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Hugging Face API error: ${response.status} - ${errorText}`);
  }

  // Response dari HuggingFace:
  // [ { label: "artificial", score: 0.98 }, { label: "human", score: 0.02 } ]
  const predictions = await response.json();
  return predictions;
}

// ─── Fungsi: Parse hasil dari HuggingFace ───────────────
function parseHuggingFaceResult(predictions, filename) {
  // Cari label "artificial" dan "human"
  const artificialEntry = predictions.find(p =>
    p.label.toLowerCase() === "artificial"
  );
  const humanEntry = predictions.find(p =>
    p.label.toLowerCase() === "human"
  );

  const aiScore = artificialEntry?.score ?? 0;
  const humanScore = humanEntry?.score ?? 0;
  const isAI = aiScore > humanScore;

  return {
    isAI,
    label: isAI ? "AI Generated" : "Real / Human",
    aiProbability: parseFloat((aiScore * 100).toFixed(1)),
    realProbability: parseFloat((humanScore * 100).toFixed(1)),
    confidence: parseFloat((Math.max(aiScore, humanScore) * 100).toFixed(1)),
    filename,
    model: HF_MODEL,
  };
}

// ─── Endpoint Health Check ───────────────────────────────
app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    message: "Server berjalan dengan baik!",
    model: HF_MODEL,
    apiKeyConfigured: !!HF_API_KEY && !HF_API_KEY.includes("xxxx"),
  });
});

// ─── Endpoint Utama: Deteksi AI ─────────────────────────
app.post("/api/detect", upload.single("image"), async (req, res) => {
  // Validasi: pastikan ada file
  if (!req.file) {
    return res.status(400).json({
      success: false,
      error: "Tidak ada file gambar yang diupload.",
    });
  }

  // Validasi: pastikan API key sudah diset
  if (!HF_API_KEY || HF_API_KEY.includes("xxxx")) {
    // Hapus file dulu
    fs.unlink(req.file.path, () => {});
    return res.status(500).json({
      success: false,
      error: "HUGGINGFACE_API_KEY belum diset di file backend/.env",
    });
  }

  console.log(`📥 File diterima: ${req.file.originalname} (${(req.file.size / 1024).toFixed(1)} KB)`);
  console.log(`🤖 Mengirim ke model: ${HF_MODEL}`);

  try {
    // Kirim gambar ke Hugging Face
    const predictions = await detectWithHuggingFace(req.file.path);
    console.log("✅ Hasil dari HuggingFace:", predictions);

    // Parse hasil menjadi format yang dimengerti frontend
    const result = parseHuggingFaceResult(predictions, req.file.originalname);

    // Hapus file setelah selesai diproses
    fs.unlink(req.file.path, (err) => {
      if (err) console.error("Gagal hapus file:", err.message);
    });

    return res.json({ success: true, result });

  } catch (err) {
    // Hapus file jika ada error
    fs.unlink(req.file.path, () => {});

    // Tangani khusus jika model masih loading
    if (err.message.startsWith("MODEL_LOADING:")) {
      const waitTime = err.message.split(":")[1];
      console.log(`⏳ Model masih loading, estimasi ${waitTime} detik.`);
      return res.status(503).json({
        success: false,
        error: `Model AI sedang disiapkan, coba lagi dalam ${waitTime} detik.`,
        retryAfter: parseInt(waitTime),
      });
    }

    console.error("❌ Error saat deteksi:", err.message);
    return res.status(500).json({
      success: false,
      error: "Gagal menghubungi model AI. Cek koneksi atau API key.",
    });
  }
});

// ─── Error Handler Global ────────────────────────────────
app.use((err, req, res, next) => {
  if (err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({
      success: false,
      error: "Ukuran file terlalu besar. Maksimal 10 MB.",
    });
  }
  console.error("Server Error:", err.message);
  return res.status(500).json({
    success: false,
    error: err.message || "Terjadi kesalahan pada server.",
  });
});

// ─── Jalankan Server ─────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Backend server berjalan di http://localhost:${PORT}`);
  console.log(`🤖 Model: ${HF_MODEL}`);
  console.log(`🔑 API Key: ${HF_API_KEY ? (HF_API_KEY.includes("xxxx") ? "❌ Belum diset!" : "✅ Terkonfigurasi") : "❌ Tidak ditemukan"}`);
});
