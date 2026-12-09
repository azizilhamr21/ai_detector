import { useState } from "react";
import "./App.css";

function App() {
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [retryAfter, setRetryAfter] = useState(null);

  function handleImageChange(event) {
    const file = event.target.files?.[0];

    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Silakan pilih file gambar.");
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      alert("Ukuran gambar maksimal 10 MB.");
      return;
    }

    setImage(file);
    setPreview(URL.createObjectURL(file));
    setResult(null);
    setErrorMsg(null);
    setRetryAfter(null);
  }

  async function handleAnalyze() {
    if (!image) {
      alert("Silakan upload gambar terlebih dahulu.");
      return;
    }

    setAnalyzing(true);
    setResult(null);

    setErrorMsg(null);
    setRetryAfter(null);

    try {
      // Bungkus gambar dalam FormData untuk dikirim ke backend
      const formData = new FormData();
      formData.append("image", image);

      const response = await fetch("/api/detect", {
        method: "POST",
        body: formData,
      });

      const data = await response.json();

      // Handle model sedang loading (503)
      if (response.status === 503) {
        setRetryAfter(data.retryAfter || 20);
        setErrorMsg(data.error || "Model AI sedang disiapkan, coba lagi sebentar.");
        return;
      }

      if (!response.ok || !data.success) {
        setErrorMsg(data.error || "Deteksi gagal.");
        return;
      }

      setResult(data.result);
    } catch (err) {
      setErrorMsg("Tidak bisa terhubung ke server. Pastikan backend berjalan.");
      console.error(err);
    } finally {
      setAnalyzing(false);
    }
  }

  function handleReset() {
    if (preview) URL.revokeObjectURL(preview);

    setImage(null);
    setPreview("");
    setResult(null);
    setAnalyzing(false);
  }

  return (
    <div className="app">
      <header className="navbar">
        <a className="brand" href="#">
          <span className="brand-icon">AI</span>
          <span>AI Detector</span>
        </a>

        <nav className="nav-links">
          <a href="#home">Home</a>
          <a href="#detector">Detector</a>
        </nav>

        <button
          className="signin-button"
          onClick={() =>
            alert("Fitur login akan ditambahkan nanti.")
          }
        >
          Sign In
        </button>
      </header>

      <main id="home" className="main-content">
        <section className="hero">
          <span className="eyebrow">
            IMAGE AUTHENTICITY CHECKER
          </span>

          <h1>
            Is this image made by <span>AI?</span>
          </h1>

          <p>
            Upload an image and prepare it for AI detection.
            Simple, fast, and easy to use.
          </p>
        </section>

        <section id="detector" className="detector-layout">
          <div className="card upload-card">
            <div className="card-heading">
              <div>
                <h2>Upload Image</h2>
                <p>Choose an image to get started.</p>
              </div>
              <span className="step-number">01</span>
            </div>

            {!preview ? (
              <label className="upload-area">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageChange}
                  hidden
                />

                <div className="upload-icon">↑</div>

                <h3>Drop your image here</h3>
                <p>or click to browse files</p>

                <span className="file-info">
                  PNG, JPG, WEBP · Max 10 MB
                </span>
              </label>
            ) : (
              <div className="preview-container">
                <img
                  src={preview}
                  alt="Image selected for analysis"
                  className="preview-image"
                />

                <div className="file-details">
                  <div className="file-name">
                    <strong>{image.name}</strong>
                    <span>
                      {(image.size / (1024 * 1024)).toFixed(2)} MB
                    </span>
                  </div>

                  <button
                    className="remove-button"
                    onClick={handleReset}
                  >
                    Remove image
                  </button>
                </div>
              </div>
            )}

            <button
              className="analyze-button"
              onClick={handleAnalyze}
              disabled={!image || analyzing}
            >
              {analyzing
                ? "Analyzing..."
                : "Analyze Image  →"}
            </button>

            <p className="privacy-note">
              Gambarmu dikirim ke server hanya untuk dianalisis, tidak disimpan.
            </p>
          </div>

          <div className="card result-card">
            <div className="card-heading">
              <div>
                <h2>Analysis Result</h2>
                <p>Your detection results will appear here.</p>
              </div>
              <span className="step-number">02</span>
            </div>

            {errorMsg ? (
              <div className="error-result">
                <div className="error-icon">{retryAfter ? "⏳" : "⚠️"}</div>
                <h3>{retryAfter ? "Model sedang disiapkan" : "Terjadi Kesalahan"}</h3>
                <p>{errorMsg}</p>
                {retryAfter && (
                  <button
                    className="analyze-button"
                    style={{ marginTop: "1rem" }}
                    onClick={handleAnalyze}
                  >
                    Coba Lagi ({retryAfter}s)
                  </button>
                )}
              </div>
            ) : !result ? (
              <div className="empty-result">
                <div className="result-icon">◎</div>
                <h3>
                  {analyzing
                    ? "Menganalisis dengan AI..."
                    : "Menunggu analisis"}
                </h3>
                <p>
                  Upload gambar lalu klik Analyze Image
                  untuk mendeteksi apakah gambar dibuat AI.
                </p>
              </div>
            ) : (
              <div className={`result-message ${result.isAI ? "result-ai" : "result-real"}`}>
                <span className={`result-badge ${result.isAI ? "badge-ai" : "badge-real"}`}>
                  {result.label}
                </span>
                <h3>
                  {result.isAI
                    ? "⚠️ Gambar ini kemungkinan dibuat oleh AI"
                    : "✅ Gambar ini kemungkinan asli / foto nyata"}
                </h3>
                <p>
                  File: <strong>{result.filename}</strong>
                </p>
              </div>
            )}

            <div className="details-section">
              <h3>Detection Details</h3>

              <div className="detail-row">
                <span>AI Probability</span>
                <strong>{result ? `${result.aiProbability}%` : "—"}</strong>
              </div>

              <div className="detail-row">
                <span>Real Probability</span>
                <strong>{result ? `${result.realProbability}%` : "—"}</strong>
              </div>

              <div className="detail-row">
                <span>Confidence Score</span>
                <strong>{result ? `${result.confidence}%` : "—"}</strong>
              </div>
            </div>

            <div className="disclaimer">
              <span>🤖</span>
              <p>
                Menggunakan model <strong>umm-maybe/AI-image-detector</strong> dari Hugging Face.
                Hasil bersifat probabilistik, bukan keputusan mutlak.
              </p>
            </div>
          </div>
        </section>

        <footer className="footer">
          <span>AI Detector</span>
          <span>AI Image Detection Project · Version 1.0</span>
        </footer>
      </main>
    </div>
  );
}

export default App;