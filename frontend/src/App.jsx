import { useEffect, useRef, useState } from "react";

export default function App() {
  const [tab, setTab] = useState("studio");
  const [dresses, setDresses] = useState([]);
  const [filter, setFilter] = useState("All");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef();

  useEffect(() => {
    fetch("/api/dresses").then((r) => r.json()).then(setDresses).catch(() =>
      setError("Backend se connect nahi ho paya. Server chal raha hai?")
    );
  }, []);

  const categories = ["All", ...new Set(dresses.map((d) => d.category))];
  const shown = filter === "All" ? dresses : dresses.filter((d) => d.category === filter);

  function pick(f) {
    if (!f) return;
    if (!f.type.startsWith("image/")) return setError("Sirf JPG ya PNG image upload karo.");
    setError("");
    setFile(f);
    setResult(null);
    setPreview(URL.createObjectURL(f));
  }

  async function generate(dress = selected) {
    if (!file) return setError("Pehle apni photo upload karo.");
    if (!dress) return setError("Ek dress select karo.");
    setSelected(dress);
    setLoading(true);
    setError("");
    const fd = new FormData();
    fd.append("photo", file);
    fd.append("dress_id", dress.id);
    try {
      const res = await fetch("/api/tryon", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Kuch galat hua.");
      setResult(data);
      setHistory((h) => [{ ...data, dressImage: dress.image }, ...h]);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app">
      <header className="top">
        <button className="btn dark" onClick={() => setTab("studio")}>Start</button>
        <div className="seg" role="tablist">
          {["studio", "gallery"].map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
              {t === "studio" ? "Studio" : "Gallery"}
            </button>
          ))}
        </div>
        <span className="brand">Fitroom</span>
      </header>

      {error && <div className="alert" role="alert">{error}</div>}

      {tab === "studio" ? (
        <main className="studio">
          <section className="card stage">
            <div className="stage-img">
              {loading ? (
                <div className="loader"><span className="spin" /><p>Dress aap par try ho rahi hai…</p></div>
              ) : result ? (
                <img src={result.result} alt="Try-on result" />
              ) : preview ? (
                <img src={preview} alt="Aapki photo" />
              ) : (
                <div
                  className={"drop" + (drag ? " over" : "")}
                  onClick={() => input.current.click()}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
                >
                  <strong>Apni photo upload karo</strong>
                  <span>Seedhi khari, saaf roshni wali full-body photo behtar kaam karti hai.</span>
                </div>
              )}
            </div>
            <div className="stage-body">
              <h2>{result ? result.dress : "Virtual try-on for clothes"}</h2>
              <p>
                {result
                  ? result.mode === "demo" ? "Demo mode: simple overlay. Real AI result ke liye backend me Replicate key lagao." : "AI try-on tayyar hai."
                  : "Ek top, dress ya poora outfit apni photo par dekho."}
              </p>
              <div className="row">
                <input ref={input} type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files[0])} />
                <button className="btn light" onClick={() => input.current.click()}>{file ? "Photo badlo" : "Photo upload karo"}</button>
                <button className="btn dark" disabled={loading || !file || !selected} onClick={() => generate()}>Try it</button>
                {result && <a className="link" href={result.result} download="tryon.jpg">Download</a>}
                {result && <button className="link" onClick={() => setResult(null)}>Original dekho</button>}
              </div>
            </div>
          </section>

          <section className="catalog">
            <div className="chips">
              {categories.map((c) => (
                <button key={c} className={"chip" + (filter === c ? " on" : "")} onClick={() => setFilter(c)}>{c}</button>
              ))}
            </div>
            <div className="grid">
              {shown.map((d) => (
                <article key={d.id} className={"card dress" + (selected?.id === d.id ? " picked" : "")}>
                  <div className="thumb" onClick={() => setSelected(d)}><img src={d.image} alt={d.name} /></div>
                  <div className="dress-body">
                    <h3>{d.name}</h3>
                    <p>{d.category}</p>
                    <button className="btn dark sm" disabled={loading} onClick={() => generate(d)}>Try it</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </main>
      ) : (
        <main className="gallery">
          {history.length === 0 ? (
            <p className="empty">Abhi koi result nahi. Studio me dress try karo, yahan save ho jayegi.</p>
          ) : (
            <div className="grid g3">
              {history.map((h, i) => (
                <article key={i} className="card">
                  <img className="full" src={h.result} alt={h.dress} />
                  <div className="dress-body"><h3>{h.dress}</h3><a className="link" href={h.result} download>Download</a></div>
                </article>
              ))}
            </div>
          )}
        </main>
      )}
    </div>
  );
}
