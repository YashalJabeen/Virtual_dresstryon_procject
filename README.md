# Mode Mirror — Virtual Dress Try-On

Mode Mirror is a React fitting-room interface backed by a FastAPI dress catalog and try-on API. The camera preview uses MediaPipe Pose and Hand Landmarker in the browser: pose landmarks position the selected garment, a closed fist selects the next look, and an open palm selects the previous look. Camera frames stay in the browser; a captured or uploaded photo is sent to the backend only when you request a try-on.

## Run on Windows

1. Start the backend in its own terminal:

   ```powershell
   cd backend
   .\run.bat
   ```

   The first run creates a virtual environment, installs `requirements.txt`, generates the demo dress images, and starts the API on `http://localhost:8000`. Check `http://localhost:8000/api/health` to confirm it is ready.

2. Start the frontend in another terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

3. Open `http://localhost:5173` and allow camera access. The first camera session downloads the MediaPipe runtime and landmark models, so an internet connection is needed initially. Camera access works on `localhost` or HTTPS.

## Try-on behavior

Without AI credentials, the API returns a simple demo garment overlay so the catalog and full request flow work locally. For AI-generated fitting results, set `REPLICATE_API_TOKEN` and `REPLICATE_MODEL` in `backend/.env`; see `backend/.env.example`. The Replicate model is a paid external service.

## Dress catalog

Add transparent PNG garments under `backend/static/dresses/`, then add their metadata to `CATALOG` in `backend/main.py`. The API serves the catalog at `/api/dresses`; uploaded and captured try-on results are written under `backend/static/results/`.
