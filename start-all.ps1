# Launch RouteSense AI (FastAPI ML service + Express.js backend + React Vite frontend)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting RouteSense AI services..." -ForegroundColor Cyan

# 1. Python FastAPI ML Service (port 8000)
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\ml_service'; python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

# 2. Node.js Express Backend (port 5000)
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; npm run dev"

# 3. React + Vite Frontend (port 5173)
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev"

Write-Host "All three services launched:" -ForegroundColor Green
Write-Host "  ML Service : http://127.0.0.1:8000/health"
Write-Host "  Backend API: http://127.0.0.1:5000/api/health"
Write-Host "  Frontend UI: http://localhost:5173"
