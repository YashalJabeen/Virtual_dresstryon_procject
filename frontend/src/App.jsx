import { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import { getGarmentPosition, isClosedFist, isOpenPalm } from "./tracking.js";

const MEDIAPIPE_WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm";
const POSE_MODEL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const GESTURE_STABILITY_MS = 300;

function Icon({ name, size = 20 }) {
  const paths = {
    camera: <><path d="M14 5h-4l-2 2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2-2Z" /><circle cx="12" cy="13" r="3" /></>,
    upload: <><path d="M12 16V4m-5 5 5-5 5 5" /><path d="M20 16v4H4v-4" /></>,
    sparkle: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z" /><path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14Z" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    hanger: <><path d="M12 3a2 2 0 0 0-2 2c0 .8.5 1.5 1.2 1.8L12 9" /><path d="m3 16 8-5a2 2 0 0 1 2 0l8 5a1 1 0 0 1-.5 1.9h-17A1 1 0 0 1 3 16Z" /></>,
    image: <><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="m21 15-5-5L5 21" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function App() {
  const [tab, setTab] = useState("studio");
  const [dresses, setDresses] = useState([]);
  const [filter, setFilter] = useState("All pieces");
  const [genderFilter, setGenderFilter] = useState("All");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [trackingStatus, setTrackingStatus] = useState("idle");
  const [overlayStyle, setOverlayStyle] = useState(null);
  const [gestureMessage, setGestureMessage] = useState("");
  const [drag, setDrag] = useState(false);
  const input = useRef(null);
  const stage = useRef(null);
  const video = useRef(null);
  const stream = useRef(null);
  const dressesRef = useRef(dresses);
  const gestureState = useRef({ candidate: null, startedAt: 0, active: null });
  const gestureTimer = useRef(null);

  useEffect(() => {
    let active = true;
    fetch("/api/dresses")
      .then((response) => {
        if (!response.ok) throw new Error("The dress collection could not be loaded.");
        return response.json();
      })
      .then((items) => { if (active) setDresses(items); })
      .catch(() => { if (active) setError("We couldn’t connect to the try-on studio. Start the Python backend, then refresh."); });
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (stream.current) stream.current.getTracks().forEach((track) => track.stop());
    if (gestureTimer.current) window.clearTimeout(gestureTimer.current);
  }, []);

  useEffect(() => {
    if (!cameraOn || !video.current || !stream.current) return;
    let disposed = false;
    let animationFrame = 0;
    let poseLandmarker;
    let handLandmarker;
    let lastDetection = 0;
    let lastOverlay = "";
    const videoElement = video.current;
    gestureState.current = { candidate: null, startedAt: 0, active: null };
    videoElement.srcObject = stream.current;
    setTrackingStatus("loading");

    async function initializeTracking() {
      try {
        const fileset = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM);
        poseLandmarker = await PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: POSE_MODEL },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
        handLandmarker = await HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: HAND_MODEL },
          runningMode: "VIDEO",
          numHands: 1,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });

        if (disposed) {
          poseLandmarker.close();
          handLandmarker.close();
          return;
        }
        setTrackingStatus("searching");

        const trackFrame = (timestamp) => {
          if (disposed) return;
          if (videoElement.readyState >= 2 && timestamp - lastDetection >= 100) {
            lastDetection = timestamp;
            try {
              const poseResult = poseLandmarker.detectForVideo(videoElement, timestamp);
              const landmarks = poseResult.landmarks?.[0];
              const fit = landmarks && stage.current
                ? getGarmentPosition(landmarks, videoElement, stage.current)
                : null;
              const signature = fit ? Object.values(fit).join("|") : "";
              if (signature !== lastOverlay) {
                lastOverlay = signature;
                setOverlayStyle(fit);
              }
              setTrackingStatus((current) => current === (fit ? "tracking" : "searching") ? current : (fit ? "tracking" : "searching"));

              const handResult = handLandmarker.detectForVideo(videoElement, timestamp);
              const hand = handResult.landmarks?.[0];
              const gesture = hand
                ? isClosedFist(hand) ? "fist" : isOpenPalm(hand) ? "open" : null
                : null;
              const state = gestureState.current;
              if (gesture !== state.candidate) {
                state.candidate = gesture;
                state.startedAt = timestamp;
              }
              if (gesture === null) {
                if (timestamp - state.startedAt >= GESTURE_STABILITY_MS) state.active = null;
              } else if (timestamp - state.startedAt >= GESTURE_STABILITY_MS && gesture !== state.active) {
                state.active = gesture;
                selectByGesture(gesture === "fist" ? 1 : -1);
              }
            } catch {
              if (!disposed) {
                setTrackingStatus("error");
                setOverlayStyle(null);
              }
              return;
            }
          }
          animationFrame = requestAnimationFrame(trackFrame);
        };
        animationFrame = requestAnimationFrame(trackFrame);
      } catch {
        if (poseLandmarker) poseLandmarker.close();
        if (handLandmarker) handLandmarker.close();
        if (!disposed) setTrackingStatus("error");
      }
    }

    initializeTracking();
    return () => {
      disposed = true;
      cancelAnimationFrame(animationFrame);
      if (poseLandmarker) poseLandmarker.close();
      if (handLandmarker) handLandmarker.close();
    };
  }, [cameraOn]);

  useEffect(() => {
    if (!preview) return undefined;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  const genderMatched = genderFilter === "All"
    ? dresses
    : dresses.filter((dress) => (dress.gender || "Women") === genderFilter);
  const categories = ["All pieces", ...new Set(genderMatched.map((dress) => dress.category))];
  const shown = filter === "All pieces"
    ? genderMatched
    : genderMatched.filter((dress) => dress.category === filter);
  dressesRef.current = shown;

  function selectByGesture(direction) {
    const collection = dressesRef.current;
    if (!collection.length) return;
    setSelected((current) => {
      const currentIndex = collection.findIndex((dress) => dress.id === current?.id);
      const baseIndex = currentIndex < 0 ? (direction > 0 ? -1 : 0) : currentIndex;
      return collection[(baseIndex + direction + collection.length) % collection.length];
    });
    setResult(null);
    setGestureMessage(direction > 0 ? "Closed fist · next look" : "Open palm · previous look");
    if (gestureTimer.current) window.clearTimeout(gestureTimer.current);
    gestureTimer.current = window.setTimeout(() => setGestureMessage(""), 1500);
  }

  function pickPhoto(nextFile) {
    if (!nextFile) return;
    if (!nextFile.type.startsWith("image/")) {
      setError("Choose an image file to continue.");
      return;
    }
    if (nextFile.size > 10 * 1024 * 1024) {
      setError("Your image needs to be smaller than 10 MB.");
      return;
    }
    setError("");
    setFile(nextFile);
    setResult(null);
    setPreview(URL.createObjectURL(nextFile));
  }

  async function startCamera() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access isn’t available here. Open this site on localhost or HTTPS, or upload a photo instead.");
      return;
    }
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      setCameraOn(true);
      setFile(null);
      setPreview(null);
      setResult(null);
    } catch (cameraError) {
      setError(cameraError.name === "NotAllowedError"
        ? "Camera access was blocked. Allow camera access in your browser settings, or upload a photo instead."
        : "We couldn’t start your camera. Check that it’s connected and try again.");
    }
  }

  function stopCamera() {
    if (stream.current) stream.current.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setCameraOn(false);
    setTrackingStatus("idle");
    setOverlayStyle(null);
    setGestureMessage("");
  }

  function captureCamera() {
    if (!video.current?.videoWidth) {
      setError("Wait for the camera preview to appear, then capture your photo.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.current.videoWidth;
    canvas.height = video.current.videoHeight;
    const context = canvas.getContext("2d");
    context.translate(canvas.width, 0);
    context.scale(-1, 1);
    context.drawImage(video.current, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      if (blob) {
        pickPhoto(new File([blob], "studio-capture.jpg", { type: "image/jpeg" }));
        stopCamera();
      }
    }, "image/jpeg", 0.92);
  }

  async function generate(dress = selected) {
    if (!file) {
      setError(cameraOn ? "Capture a photo from your camera first." : "Upload a photo of yourself to get started.");
      return;
    }
    if (!dress) {
      setError("Choose a piece from the collection first.");
      return;
    }
    setSelected(dress);
    setLoading(true);
    setError("");
    const formData = new FormData();
    formData.append("photo", file);
    formData.append("dress_id", dress.id);
    try {
      const response = await fetch("/api/tryon", { method: "POST", body: formData });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Your try-on couldn’t be created. Please try again.");
      setResult(data);
      setHistory((items) => [{ ...data, dressImage: dress.image }, ...items]);
    } catch (requestError) {
      setError(requestError.message || "Your try-on couldn’t be created. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="wordmark" href="#" onClick={() => setTab("studio")} aria-label="Mode Mirror home">
          <span className="wordmark-icon"><Icon name="hanger" size={22} /></span>
          <span>mode<span className="wordmark-light">mirror</span></span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={tab === "studio" ? "nav-link active" : "nav-link"} onClick={() => setTab("studio")}>The studio</button>
          <button className={tab === "gallery" ? "nav-link active" : "nav-link"} onClick={() => setTab("gallery")}>Saved looks <span className="saved-count">{history.length}</span></button>
        </nav>
        <a className="header-note" href="#how-it-works">A new way to try</a>
      </header>

      <main>
        <section className="intro">
          <div className="eyebrow"><span className="eyebrow-dot" /> YOUR FIT, REIMAGINED</div>
          <div className="intro-row">
            <div>
              <h1>Find the feeling<br />of <em>the right fit.</em></h1>
              <p className="intro-copy">A little fitting room magic. See a new look on you, before it’s yours.</p>
            </div>
            <div className="intro-aside"><span className="aside-number">01</span><span>YOUR PERSONAL<br />VIRTUAL FITTING ROOM</span></div>
          </div>
        </section>

        {error && <div className="notice" role="alert"><span>{error}</span><button aria-label="Dismiss message" onClick={() => setError("")}><Icon name="close" size={17} /></button></div>}

        {tab === "studio" ? (
          <section className="studio-layout" aria-label="Virtual fitting room">
            <div className="tryon-column">
              <div className="preview-frame">
                <div className="preview-topline">
                  <span className="live-label"><span className={cameraOn ? "live-dot on" : "live-dot"} />{cameraOn ? "CAMERA PREVIEW" : result ? "YOUR LOOK" : "FITTING ROOM"}</span>
                  <span className="preview-index">{cameraOn ? trackingStatus === "tracking" ? "POSE TRACKING ON" : trackingStatus === "error" ? "TRACKING UNAVAILABLE" : trackingStatus === "searching" ? "FINDING PERSON" : "STARTING BODY TRACKING" : selected ? `LOOK  /  ${String(dresses.findIndex((dress) => dress.id === selected.id) + 1).padStart(2, "0")}` : "READY WHEN YOU ARE"}</span>
                </div>
                <div
                  ref={stage}
                  className={"preview-stage" + (drag ? " drag-over" : "")}
                  onDragOver={(event) => { event.preventDefault(); setDrag(true); }}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(event) => { event.preventDefault(); setDrag(false); pickPhoto(event.dataTransfer.files[0]); }}
                >
                  {result ? (
                    <img className="result-image" src={result.result} alt={`Virtual try-on in ${result.dress}`} />
                  ) : cameraOn ? (
                    <>
                      <video ref={video} className="camera-feed" autoPlay playsInline muted />
                      {selected && overlayStyle && <img className="garment-overlay" style={overlayStyle} src={selected.image} alt="" />}
                      <span className="stage-hint">{gestureMessage || (trackingStatus === "loading" ? "Loading body and hand tracking…" : trackingStatus === "error" ? "Tracking unavailable. Check your internet connection and restart the camera." : trackingStatus === "tracking" ? "Close your fist for the next look · open your palm for the previous look" : "Fist: next · open palm: previous · step back for overlay")}</span>
                    </>
                  ) : preview ? (
                    <div className="photo-preview">
                      <img className="person-image" src={preview} alt="Your uploaded fitting photo" />
                      <span className="photo-label"><Icon name="image" size={15} /> YOUR PHOTO</span>
                    </div>
                  ) : (
                    <button className="empty-stage" onClick={() => input.current?.click()}>
                      <span className="empty-icon"><Icon name="camera" size={26} /></span>
                      <span className="empty-title">Your fitting room awaits</span>
                      <span className="empty-copy">Turn on your camera or add a photo to see your look come together.</span>
                      <span className="empty-cta">ADD A PHOTO <Icon name="arrow" size={15} /></span>
                    </button>
                  )}
                  {loading && <div className="loading-cover"><span className="loader-ring" /><span>Putting your look together</span></div>}
                  {cameraOn && <span className="camera-badge"><span /> CAMERA ON</span>}
                </div>
                <div className="preview-controls">
                  <input ref={input} type="file" accept="image/*" hidden onChange={(event) => { pickPhoto(event.target.files[0]); event.target.value = ""; }} />
                  {cameraOn ? (
                    <>
                      <button className="button button-dark" onClick={captureCamera}><Icon name="camera" size={17} /> Capture photo</button>
                      <button className="button button-outline" onClick={stopCamera}>Turn camera off</button>
                    </>
                  ) : (
                    <>
                      <button className="button button-dark" onClick={startCamera}><Icon name="camera" size={17} /> Use my camera</button>
                      <button className="button button-outline" onClick={() => input.current?.click()}><Icon name="upload" size={17} /> {file ? "Change photo" : "Upload a photo"}</button>
                    </>
                  )}
                  {result && <a className="download-link" href={result.result} download="mode-mirror-look.jpg">Download look <Icon name="arrow" size={15} /></a>}
                </div>
                <div className="privacy-note"><span className="privacy-lock">✳</span> Live tracking stays in your browser. A photo is sent only when you create a try-on.</div>
              </div>

              <div className="how-strip" id="how-it-works">
                <div className="how-heading"><span className="eyebrow">HOW IT WORKS</span><span>Three little steps.</span></div>
                <div className="how-step"><span>01</span><div><strong>Step in</strong><small>Camera or photo</small></div></div>
                <div className="how-step"><span>02</span><div><strong>Pick a look</strong><small>Fist: next · palm: previous</small></div></div>
                <div className="how-step"><span>03</span><div><strong>Make it yours</strong><small>Capture & save</small></div></div>
              </div>
            </div>

            <aside className="collection-panel">
              <div className="collection-heading">
                <div><span className="eyebrow">THE EDIT</span><h2>Pieces to<br /><em>try on.</em></h2></div>
                <span className="piece-count">{shown.length.toString().padStart(2, "0")}<small> PIECES</small></span>
              </div>
              <div className="gender-list" aria-label="Filter by collection">
                {["All", "Women", "Men"].map((gender) => (
                  <button
                    key={gender}
                    className={genderFilter === gender ? "gender-filter active" : "gender-filter"}
                    aria-pressed={genderFilter === gender}
                    onClick={() => setGenderFilter(gender)}
                  >
                    {gender}
                  </button>
                ))}
              </div>
              <div className="category-list" aria-label="Filter by category">
                {categories.map((category) => <button key={category} className={filter === category ? "category active" : "category"} onClick={() => setFilter(category)}>{category}</button>)}
              </div>
              <div className="dress-list">
                {shown.map((dress, index) => (
                  <article key={dress.id} className={"dress-card" + (selected?.id === dress.id ? " selected" : "")}>
                    <button className="dress-select" onClick={() => { setSelected(dress); setError(""); setResult(null); }}>
                      <span className="dress-thumb"><img src={dress.image} alt="" loading="lazy" /></span>
                      <span className="dress-info"><span className="dress-category">{dress.gender ? `${dress.gender} · ` : ""}{dress.category}</span><strong>{dress.name}</strong><span className="dress-detail">{index === 0 ? "A little something special" : "A new favorite, perhaps"}</span></span>
                      <span className="dress-arrow"><Icon name="arrow" size={16} /></span>
                    </button>
                    <button className="try-piece" onClick={() => generate(dress)} disabled={loading}>{loading && selected?.id === dress.id ? "Creating…" : "Try this piece"}</button>
                  </article>
                ))}
                {dresses.length === 0 && <div className="collection-empty"><Icon name="hanger" size={23} /><strong>Your edit is on its way.</strong><span>Start the backend to load the collection.</span></div>}
                {dresses.length > 0 && shown.length === 0 && <div className="collection-empty"><Icon name="hanger" size={23} /><strong>No pieces in this filter.</strong><span>Choose another collection or category.</span></div>}
              </div>
              <div className="collection-foot"><Icon name="sparkle" size={17} /><span>Good style is all about how it makes you feel.</span></div>
            </aside>
          </section>
        ) : (
          <section className="saved-page">
            <div className="saved-heading"><div><span className="eyebrow">YOUR LITTLE LOOKBOOK</span><h2>Looks to <em>remember.</em></h2></div><button className="button button-outline" onClick={() => setTab("studio")}>Back to the studio <Icon name="arrow" size={16} /></button></div>
            {history.length === 0 ? (
              <div className="saved-empty"><span className="empty-icon"><Icon name="sparkle" size={25} /></span><h3>Your lookbook starts here.</h3><p>Try a piece in the studio and your favorite looks will find a home here.</p><button className="button button-dark" onClick={() => setTab("studio")}>Explore the collection <Icon name="arrow" size={16} /></button></div>
            ) : (
              <div className="saved-grid">{history.map((look, index) => <article className="saved-card" key={`${look.result}-${index}`}><img src={look.result} alt={`Look in ${look.dress}`} /><div><span className="eyebrow">YOUR LOOK · {String(history.length - index).padStart(2, "0")}</span><h3>{look.dress}</h3><a href={look.result} download="mode-mirror-look.jpg">Download your look <Icon name="arrow" size={15} /></a></div></article>)}</div>
            )}
          </section>
        )}
      </main>
      <footer className="site-footer"><a className="wordmark footer-mark" href="#" onClick={() => setTab("studio")}><span className="wordmark-icon"><Icon name="hanger" size={19} /></span><span>mode<span className="wordmark-light">mirror</span></span></a><span>Get dressed for the feeling.</span><span>MADE FOR YOUR MIRROR MOMENT</span></footer>
    </div>
  );
}
