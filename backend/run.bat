@echo off
setlocal
cd /d "%~dp0"

where uv >nul 2>&1
if not errorlevel 1 goto use_uv

if not exist ".venv\Scripts\python.exe" (
  py -3 -m venv .venv
  if errorlevel 1 (
    echo Could not create the backend environment. Install Python 3 and try again.
    exit /b 1
  )
)

".venv\Scripts\python.exe" -c "import fastapi, uvicorn, multipart, PIL, dotenv, replicate" >nul 2>&1
if errorlevel 1 (
  echo Installing backend requirements...
  ".venv\Scripts\python.exe" -m pip install -r requirements.txt
  if errorlevel 1 exit /b 1
)
goto start_server

:use_uv
if not exist ".venv\Scripts\python.exe" (
  uv venv .venv
  if errorlevel 1 exit /b 1
)
uv pip install --python ".venv\Scripts\python.exe" -r requirements.txt
if errorlevel 1 exit /b 1

:start_server
".venv\Scripts\python.exe" make_dresses.py
if errorlevel 1 exit /b 1

echo Starting the API at http://localhost:8000
".venv\Scripts\python.exe" -m uvicorn main:app --reload --port 8000
