import io, os, uuid
import json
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
CATALOG_ASSET_DIR = BASE / "catalog_assets"
CATALOG_MANIFEST = BASE / "catalog_items.json"
RESULT_DIR.mkdir(parents=True, exist_ok=True)
CATALOG_ASSET_DIR.mkdir(parents=True, exist_ok=True)

if not DRESS_DIR.exists() or not any(DRESS_DIR.glob("*.png")):
    import make_dresses  # noqa: F401  (demo dresses bana deta hai)

MAX_CATALOG_ITEMS = 100
BASE_CATALOG = [
    {"id": "lilac-blazer", "name": "Cropped blazer", "category": "Jackets", "file": "lilac-blazer.png", "kind": "upper_body", "gender": "Women"},
    {"id": "butter-trousers", "name": "Pleated trousers", "category": "Trousers", "file": "butter-trousers.png", "kind": "lower_body", "gender": "Women"},
    {"id": "sage-top", "name": "Mock-neck top", "category": "Tops", "file": "sage-top.png", "kind": "upper_body", "gender": "Women"},
    {"id": "rose-dress", "name": "Rose midi dress", "category": "Dresses", "file": "rose-dress.png", "kind": "dresses", "gender": "Women"},
    {"id": "midnight-dress", "name": "Midnight evening dress", "category": "Dresses", "file": "midnight-dress.png", "kind": "dresses", "gender": "Women"},
    {"id": "coral-dress", "name": "Coral summer dress", "category": "Dresses", "file": "coral-dress.png", "kind": "dresses", "gender": "Women"},
]


def load_imported_catalog():
    if not CATALOG_MANIFEST.is_file():
        return []
    items = json.loads(CATALOG_MANIFEST.read_text(encoding="utf-8"))
    if not isinstance(items, list):
        raise ValueError(f"{CATALOG_MANIFEST} must contain a JSON list.")
    if len(BASE_CATALOG) + len(items) > MAX_CATALOG_ITEMS:
        raise ValueError(f"Catalog exceeds the {MAX_CATALOG_ITEMS}-item limit.")

    validated = []
    seen_ids = {item["id"] for item in BASE_CATALOG}
    for item in items:
        if not isinstance(item, dict):
            raise ValueError(f"Invalid catalog entry in {CATALOG_MANIFEST}: {item!r}")
        filename = item.get("file")
        if (
            not isinstance(item.get("id"), str)
            or not isinstance(item.get("name"), str)
            or not isinstance(item.get("category"), str)
            or item.get("kind") not in {"upper_body", "lower_body", "dresses"}
            or item.get("gender") not in {"Men", "Women"}
            or not isinstance(filename, str)
            or Path(filename).name != filename
            or filename in {".", ".."}
            or item.get("id") in seen_ids
            or not (CATALOG_ASSET_DIR / filename).is_file()
        ):
            raise ValueError(f"Invalid catalog entry in {CATALOG_MANIFEST}: {item!r}")
        seen_ids.add(item["id"])
        validated.append(item)
    return validated


CATALOG = BASE_CATALOG + load_imported_catalog()

app = FastAPI(title="Virtual Try-On API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
app.mount("/static", StaticFiles(directory=BASE / "static"), name="static")
app.mount("/catalog", StaticFiles(directory=CATALOG_ASSET_DIR), name="catalog")


@app.get("/api/dresses")
def dresses():
    return [
        {
            **item,
            "image": item.get("image", f"/static/dresses/{item['file']}"),
        }
        for item in CATALOG
    ]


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

    dress_dir = CATALOG_ASSET_DIR if item.get("source") else DRESS_DIR
    dress_path = dress_dir / item["file"]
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
