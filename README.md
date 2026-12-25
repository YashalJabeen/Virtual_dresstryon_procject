# Mode Mirror — Virtual Dress Try-On

Mode Mirror is a React fitting-room interface backed by a FastAPI upper-body catalog and try-on API. The camera preview uses MediaPipe Pose and Hand Landmarker in the browser: pose landmarks position the selected garment, an open palm selects the first upper-body look, and a closed fist selects the next one. Camera frames stay in the browser; a captured or uploaded photo is sent to the backend only when you request a try-on.

## Run on Windows

1. Start the backend in its own terminal:

   ```powershell
   cd backend
   .\run.bat
   ```

   The first run creates a virtual environment, installs `requirements.txt`, and starts the API on `http://localhost:8000`. Check `http://localhost:8000/api/health` to confirm it is ready.

2. Start the frontend in another terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

3. Open `http://localhost:5173` and allow camera access. The first camera session downloads the MediaPipe runtime and landmark models, so an internet connection is needed initially. Camera access works on `localhost` or HTTPS.

## Try-on behavior

Without AI credentials, the API returns a simple demo garment overlay so the catalog and full request flow work locally. For AI-generated fitting results, set `REPLICATE_API_TOKEN` and `REPLICATE_MODEL` in `backend/.env`; see `backend/.env.example`. The Replicate model is a paid external service.

## Local training prototype

The provided ZIPs contain edge maps and corresponding clothing silhouettes, not the garment textures and paired try-on targets needed to train a realistic virtual try-on model. The local prototype learns **edge map → clothing silhouette mask** instead; it does not replace the try-on API or generate realistic try-on photos.

Use Python 3.11 for the optional PyTorch environment:

```powershell
cd backend
py -3.11 -m venv .venv-training
.\.venv-training\Scripts\python -m pip install -r requirements-training.txt
.\.venv-training\Scripts\python train_prototype.py --train-zip D:\Train.zip --test-zip D:\Test.zip
```

By default, training samples up to 2,048 paired images and evaluates on the full supplied test split. The model and IoU/Dice/pixel-accuracy report are saved under `backend/models/`; extracted images are kept under `backend/data/`. Both paths are ignored by Git.

## Upper-body catalog for women and men

Import a balanced subset of upper-body apparel from [Fashion Product Images (Small)](https://www.kaggle.com/datasets/paramaggarwal/fashion-product-images-small). Only Topwear rows are eligible; one-piece dresses and accessories are excluded. Its Kaggle page declares the dataset MIT-licensed. The importer records source, author, license, and Topwear metadata:

```powershell
cd backend
.\.venv-training\Scripts\python -m pip install -r requirements-training.txt
.\.venv-training\Scripts\python import_catalog.py --per-gender 47
```

The catalog contains upper-body pieces only and is capped at 100 items. The importer creates transparent clothing-only PNGs in a consistent 300 × 400 canvas; aspect-preserving interpolation smooths display but cannot restore detail absent from the small source thumbnails. Original JPEGs are retained in `backend/catalog_sources/` and are not served to the website. Use the collection filters to show all, women’s, or men’s pieces. An open palm selects the first visible upper-body piece; a fist selects the next one.

Run the importer before starting the backend, or restart the backend after importing so it reloads the generated catalog. The provided Train/Test ZIPs remain separate model-training inputs and are not used as storefront products.

## Catalog assets

The website serves only transparent upper-body product cutouts from `backend/catalog_assets/` through `/catalog/`. Source photographs are outside the web-served directory. Uploaded and captured try-on results are written under `backend/static/results/`.
