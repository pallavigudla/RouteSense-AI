# RouteSense AI

A full-stack route prediction and arrival reliability platform built with a clean blue-and-white interface (no login, registration, or admin portal).

## Technology Stack
- **Frontend:** React.js, Vite, Tailwind CSS, Leaflet.js + OpenStreetMap
- **Backend:** Node.js, Express.js
- **Database:** MongoDB Atlas Free Cluster (Mongoose)
- **AI / ML Service:** Python, FastAPI, Scikit-learn (`RandomForestRegressor` + vectorized Monte Carlo Simulation)
- **External APIs:**
  - **OSRM** — alternative driving routes and turn-by-turn steps
  - **Nominatim** — location autocomplete and geocoding
  - **TomTom** — live traffic flow, incidents, accidents, and road closures
  - **OpenWeather** — live corridor weather, visibility, precipitation, wind
  - **data.gov.in** — historical road accident datasets (cached in MongoDB Atlas)

## Route Preference & Ranking Logic
Users **must select their route preference before clicking Find Routes**:
1. **Fastest Route** — sorted by Random Forest predicted travel time (ascending).
2. **Shortest Route** — sorted by route distance (ascending).
3. **Most Reliable Route** — sorted by Monte Carlo on-time arrival probability (descending).

RouteSense AI **never replaces** the user's selected preference. When a user chooses Fastest (or Shortest) and deadline risk is elevated or a substantially more reliable route exists, the app highlights their chosen route in blue and displays a clear **Deadline Risk Warning** banner with an optional manual switch button.

Users can also switch between **Fastest**, **Shortest**, and **Reliable** after results are displayed to re-rank and update the blue highlighted route on OpenStreetMap immediately.

## Project Structure
```
Route/
├── backend/       # Express.js API, MongoDB models, external API integrations, ranking logic
├── ml_service/    # Python FastAPI service with Random Forest Regression & Monte Carlo simulation
├── frontend/      # React + Vite + Tailwind CSS + Leaflet/OpenStreetMap UI
└── start-all.ps1  # Helper script to launch all 3 services in Windows PowerShell
```

## Setup

### 1. Configure Environment Variables
Copy the `.env.example` files and add your API keys / MongoDB Atlas URI:
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item ml_service\.env.example ml_service\.env
Copy-Item frontend\.env.example frontend\.env
```

> **Honest live-data behavior:** When `TOMTOM_API_KEY`, `OPENWEATHER_API_KEY`, `DATA_GOV_IN_API_KEY`, or `MONGODB_URI` are left blank, the backend runs transparently in baseline mode and explicitly reports each source's status in the UI. It never fabricates live traffic, weather, route distances, travel times, or reliability percentages.

### 2. Install Dependencies
```powershell
# ML service
cd ml_service
pip install -r requirements.txt

# Backend
cd ..\backend
npm install

# Frontend
cd ..\frontend
npm install
```

### 3. Run All Services
```powershell
# From C:\Users\Pallavi Siri\Desktop\Route
.\start-all.ps1
```

Or run them in separate terminals:
- **ML Service:** `cd ml_service; python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`
- **Backend:** `cd backend; npm run dev`
- **Frontend:** `cd frontend; npm run dev`

Open `http://localhost:5173`.

## Tests
```powershell
# Backend ranking unit tests
cd backend; npm test

# ML service pytest suite
cd ml_service; pytest -q

# Frontend production build
cd frontend; npm run build
```

---

## Economy & Freemium Model (Slide 5: The Economy)

RouteSense AI implements three proposed hackathon demonstration tiers without requiring login or payment for Free route planning:

| Plan | Price (Demo) | Highlights |
|---|---|---|
| **Free** | ₹0/month | Unlimited basic route planning (fair-use), Fastest/Shortest/Most Reliable, live traffic & weather, alerts, arrival probability, OpenStreetMap navigation |
| **Premium** | ₹99/month | Saved frequently travelled routes, personal travel history (predicted vs observed), P95 departure-time recommendations, browser departure/deadline alerts, reliability analytics |
| **Business** | ₹2,999/month | Multi-stop delivery deadline evaluation, per-delivery arrival probabilities, downloadable CSV reports, authorized revocable API keys (`POST /api/v1/predict`, 60 req/min) |

### Razorpay Test Mode Setup
Add test credentials to `backend/.env` (never commit secrets or expose them in frontend code):
```env
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxxxxx
PAYMENT_MODE=test
```

When Razorpay test credentials are not configured, checkout falls back to a clearly labeled **Demo Test Mode** confirmation flow (no real payment is collected). All payment verification happens server-side via HMAC-SHA256 signature validation, and paid API endpoints verify active, non-expired subscription status on the backend.

### Additional MongoDB Atlas Collections
- `customers` (optional Premium/Business accounts; passwords hashed with `scrypt`)
- `subscriptions` (`customerId`, `planType`, `subscriptionStatus`, `paymentStatus`, `paymentReference`, `startDate`, `expiryDate`)
- `saved_routes` (`customerId`, `routeName`, `origin`, `destination`, `arrivalDeadline`, `createdAt`)
- `travel_history` (`customerId`, `routeId`, `predictedTravelTime`, `actualTravelTime`, `arrivalProbability`, `tripDate`)
- `business_deliveries` (`businessId`, `deliveryDestination`, `deliveryDeadline`, `predictedArrival`, `arrivalProbability`, `deliveryStatus`)
- `payments` (`customerId`, `paymentOrderId`, `paymentReference`, `amount`, `currency`, `paymentStatus`, `environment`, `createdAt` — never stores card numbers, CVV, or UPI credentials)
- `api_keys` (SHA-256 hashed revocable Business API keys)

### Business API Example
```http
POST /api/v1/predict
X-API-Key: rs_biz_<your-key>
Content-Type: application/json

{
  "origin": { "lat": 16.5115, "lon": 80.6160, "name": "Vijayawada" },
  "destination": { "lat": 16.3067, "lon": 80.4365, "name": "Guntur" },
  "arrivalDeadlineTime": "18:00",
  "preference": "reliable"
}
```

---

## Updated Two-Plan Subscription Model & Manual QR Verification

RouteSense AI now offers **two plans** only (Free and ₹99 / 30-day Premium), keeping the same blue-and-white interface for both:

- **Free (₹0 forever):** No login required for route planning, autocomplete, Fastest/Shortest/Most Reliable, live traffic, weather, alerts, arrival probability, and basic navigation.
- **Premium (₹99 / 30 days):** Saved favourite routes, personal travel history (predicted vs observed), P95 departure-time recommendations, smart deadline risk alerts, controlled-interval reliability refreshes during active navigation, personal analytics, and CSV journey reports.

### QR Code Payment Asset
Place your exact UPI QR code image at:
```
frontend/public/images/payment-qr.png
```
Leave `REAL_QR_PAYMENTS_ENABLED=false` in `backend/.env` during hackathon prototype demos so real money is not requested.

### Prototype Demo User (`Try Premium Demo`)
- **Name:** `Pallavi`
- **Email:** `pallavi@example.com`
- **Plan:** `Premium` (Active, 30 days, `isDemoUser: true`)
- Demo payment records are flagged `isDemoPayment: true` and strictly **excluded from real revenue**.

### Manual Developer-Only Payment Verification (CLI — No Public Admin Portal)
```powershell
cd "C:\Users\Pallavi Siri\Desktop\Route\backend"

# 1. List pending, approved, and rejected requests (and real revenue excluding demo)
node scripts/verify-payment.js list

# 2. After independently verifying INR 99 received & UTR match in your bank/UPI app:
node scripts/verify-payment.js approve <paymentId> "Verified in receiving UPI account"

# 3. Reject an invalid or unverified payment (user stays on Free plan):
node scripts/verify-payment.js reject <paymentId> "Payment not received"
```

---

## Delivery Operator Premium Features

- **Free (₹0/month):** Everyday commuters — unchanged main interface with no mandatory login.
- **Premium (₹99 / 30 days):** Delivery companies, courier services, and small businesses — *"Manage multiple deliveries and reduce the risk of missed delivery deadlines."*
  - **Try Premium Demo (as Pallavi):** Opens a dedicated `Delivery Operator` demo session (`pallavi@example.com`, `isDemoUser: true`) with a pre-built **5-stop Andhra Pradesh demonstration trip** (Vijayawada Depot → Mangalagiri, Guntur, Tenali, Gannavaram, Nunna) using real OSRM routing, Random Forest leg prediction, and cumulative correlated Monte Carlo simulation.
  - **Delivery Routes Menu:** Plan trips (add/edit/remove/reorder stops, High/Medium/Low priorities, unloading durations, optional return to warehouse), inspect numbered multi-stop Leaflet maps, receive Smart Delay Alerts (with operator confirmation before changing sequence), launch full-screen live delivery navigation with **Mark as Delivered** recalculation, view **Delivery Analytics** (observed on-time rate vs predicted reliability), and download **CSV Delivery Reports**.

---

## Authentication & Seeded Demo User Setup

### Environment Variables (`backend/.env`)
```env
JWT_SECRET=your-long-random-secret
JWT_EXPIRES_IN=2h
COOKIE_SECURE=false          # Set true in production HTTPS
DEMO_USER_PASSWORD=your-demo-password-here
SMTP_HOST=                   # Leave blank if email recovery is not configured
SMTP_USER=
SMTP_PASS=
```

### Seed Pallavi's Premium Demo Account (Idempotent)
Set `DEMO_USER_PASSWORD` in `backend/.env` (never hardcode plaintext passwords!), ensure MongoDB Atlas is connected and your IP is whitelisted, then run:
```powershell
cd "C:\Users\Pallavi Siri\Desktop\Route\backend"
node scripts/seed-demo-user.js
```
This idempotently creates/updates:
- **Full name:** `Pallavi`
- **Email:** `pallavigudla1313@gmail.com`
- **Account purpose:** `Delivery and Logistics`
- **Subscription:** `Premium` (`Active`, 30 days, `isDemoUser: true`, excluded from real revenue)

### Auth & User Endpoints
- `POST /api/auth/register` (bcrypt hashed, unique email index, defaults to Free plan)
- `POST /api/auth/login` (rate-limited, HttpOnly JWT cookie + Bearer token)
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/auth/forgot-password` (honestly returns `503` when SMTP is unconfigured)
- `POST /api/auth/reset-password` (single-use expiring SHA-256 hashed token)
- `GET /api/user/profile` & `PATCH /api/user/profile`
- `GET /api/user/subscription`
- `GET /api/user/history` & `POST /api/user/history`
- `GET /api/user/deliveries` (Premium only)
- `GET /api/user/payments`
