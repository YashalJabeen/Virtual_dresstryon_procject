# Fitroom — Virtual Try-On (FastAPI + React)

## Backend
```bash
cd backend
python -m venv venv && source venv/bin/activate   # Windows: venv\Scripts\activate
pip install -r requirements.txt
python make_dresses.py          # demo dresses banata hai
cp .env.example .env            # (optional) Replicate key yahan daalo
uvicorn main:app --reload --port 8000
```

## Frontend
```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173
```

## Apni dresses lagana
1. PNG (transparent background) `backend/static/dresses/` me rakho.
2. `backend/main.py` ke `CATALOG` me entry add karo (`kind`: upper_body / lower_body / dresses).

## Real AI try-on
Demo mode sirf overlay hai. Asli result ke liye Replicate par IDM-VITON model ka `owner/name:version`
`.env` me `REPLICATE_MODEL` me daalo aur `REPLICATE_API_TOKEN` set karo. (Paid API hai.)
