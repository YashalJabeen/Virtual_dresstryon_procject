import io, os, uuid
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps

load_dotenv()
BASE = Path(__file__).parent
DRESS_DIR = BASE / "static" / "dresses"
RESULT_DIR = BASE / "static" / "results"
RESULT_DIR.mkdir(parents=True, exist_ok=True)

if not DRESS_DIR.exists() or not any(DRESS_DIR.glob("*.png")):
    import make_dresses  # noqa: F401  (demo dresses bana deta hai)

# ---- Dress catalog: yahan apni dresses add karo ----
CATALOG = [
    {"id": "lilac-blazer", "name": "Cropped blazer", "category": "Jackets", "file": "lilac-blazer.png", "kind": "upper_body"},
    {"id": "butter-trousers", "name": "Pleated trousers", "category": "Trousers", "file": "butter-trousers.png", "kind": "lower_body"},
    {"id": "sage-top", "name": "Mock-neck top", "category": "Tops", "file": "sage-top.png", "kind": "upper_body"},
    {"id": "rose-dress", "name": "Rose midi dress", "category": "Dresses", "file": "rose-dress.png", "kind": "dresses"},
    {"id": "midnight-dress", "name": "Midnight evening dress", "category": "Dresses", "file": "midnight-dress.png", "kind": "dresses"},
    {"id": "coral-dress", "name": "Coral summer dress", "category": "Dresses", "file": "coral-dress.png", "kind": "dresses"},
]

app = FastAPI(title="Virtual Try-On API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")


@app.get("/api/dresses")
def dresses():
    return [{**d, "image": f"/static/dresses/{d['file']}"} for d in CATALOG]


@app.get("/api/health")
def health():
    return {"status": "ok"}


def overlay_tryon(person: Image.Image, dress_path: Path) -> Image.Image:
    """Demo mode: dress ko person ke upar center me paste karta hai (AI nahi)."""
    person = ImageOps.exif_transpose(person).convert("RGBA")
    dress = Image.open(dress_path).convert("RGBA")
    w, h = person.size
    target_w = int(w * 0.62)
    dress = dress.resize((target_w, int(dress.height * target_w / dress.width)))
    x = (w - dress.width) // 2
    y = int(h * 0.18)
    person.alpha_composite(dress, (x, y))
    return person.convert("RGB")


def replicate_tryon(person_bytes: bytes, dress_path: Path, item: dict) -> bytes:
    import replicate

    with dress_path.open("rb") as garment:
        output = replicate.run(
            os.environ["REPLICATE_MODEL"],
            input={
                "human_img": io.BytesIO(person_bytes),
                "garm_img": garment,
                "garment_des": item["name"],
                "category": item["kind"],
            },
        )
    if hasattr(output, "read"):
        return output.read()
    import urllib.request
    return urllib.request.urlopen(str(output)).read()


@app.post("/api/tryon")
async def tryon(photo: UploadFile = File(...), dress_id: str = Form(...)):
    item = next((d for d in CATALOG if d["id"] == dress_id), None)
    if not item:
        raise HTTPException(404, "Dress nahi mili.")
    if not (photo.content_type or "").startswith("image/"):
        raise HTTPException(400, "Sirf image file upload karo (JPG ya PNG).")

    data = await photo.read()
    if len(data) > 10 * 1024 * 1024:
        raise HTTPException(400, "Image 10 MB se choti honi chahiye.")

    dress_path = DRESS_DIR / item["file"]
    mode = "ai" if os.getenv("REPLICATE_API_TOKEN") and os.getenv("REPLICATE_MODEL") else "demo"
    try:
        if mode == "ai":
            img = Image.open(io.BytesIO(replicate_tryon(data, dress_path, item))).convert("RGB")
        else:
            img = overlay_tryon(Image.open(io.BytesIO(data)), dress_path)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(500, f"Try-on fail hua: {e}")

    name = f"{uuid.uuid4().hex}.jpg"
    img.save(RESULT_DIR / name, quality=92)
    return {"result": f"/static/results/{name}", "mode": mode, "dress": item["name"]}
