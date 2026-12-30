# RouteSense AI — Python FastAPI ML Service

Predicts per-route travel times with **Scikit-learn Random Forest Regression** and estimates **on-time arrival probability** before a user deadline via **Monte Carlo Simulation**.

## Endpoints
- `GET /health` — Model metadata, validation `R^2`, MAE, and default Monte Carlo trials.
- `POST /predict` — Accepts route features (from OSRM, TomTom, OpenWeather, data.gov.in) and returns predicted travel times, P50/P90/P95 percentiles, deadline buffer, risk level, and on-time arrival probabilities.
- `POST /retrain` — Retrains the Random Forest model using real observed trip samples combined with the baseline physics corpus.

## Run Locally
```powershell
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
