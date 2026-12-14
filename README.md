# Headwind · weather-aware truck routing

**Live app:** https://headwind-uoag.onrender.com (free hosting: the first visit after a quiet spell takes up to a minute to wake up). **Demo storm:** [Denver → Salt Lake City with a simulated storm](https://headwind-uoag.onrender.com/?from=39.73920%2C-104.99030%2CDenver%2C+CO&to=40.76080%2C-111.89100%2CSalt+Lake+City%2C+UT&leave=2026-12-15T15%3A00%3A00.000Z&load=42000&every=25&driven=0&scenario=demo-storm).

Headwind plans a truck trip around the weather. You give it a start, a destination, a departure time and the load. It builds three routes, checks the forecast at each point **at the time the truck will be there**, scores the risk with the load in mind, and tells you which route to take, whether to wait, and where to stop.

It works like a maps app: the map fills the screen, the trip lives in a panel (a bottom sheet on phones, a side panel on computers), and one big button starts the drive.

| Plan on a phone | Storm ahead: wait | Driving | Plan on a computer |
|---|---|---|---|
| ![Plan on a phone](docs/screens/phone-plan.jpg) | ![Demo storm: wait advice](docs/screens/phone-storm.jpg) | ![Drive mode](docs/screens/phone-drive.jpg) | ![Plan on a computer](docs/screens/desktop-plan.jpg) |

**Stack:** React + Vite + TypeScript (frontend), Django + Django REST Framework (backend), MapLibre GL (map). No database: every request is computed from live routing and forecast data.

---

## Features

### Plan a trip
- **Trip form:** start and end with place search (type a city, pick from the list), departure date and time, cargo weight in lb, how often to check the weather (every 10, 25 or 50 miles) and hours already driven today.
- **One-tap example:** "Denver → Salt Lake City" fills the form and plans it.
- **Three routes** for every trip. When the routing service returns fewer than three, Headwind builds the third itself (see [Assumptions](#assumptions-and-choices)).
- **Weather at the truck's own arrival time:** each checkpoint uses the hourly forecast for the hour the truck reaches it, with required rest breaks pushing later checkpoints back.
- **Risk score per checkpoint** from wind, rain and snow, with the load-weight rules for wind ([table below](#risk-rules)).
- **Ranked recommendation:** fewest No Travel miles, then Severe, then High, then lowest average risk, then shortest travel time.
- **One-line verdict:** "Route A is clear", "Route B, with care", "Wait 4 h, then roll" or "Don't roll today", with the reason in one sentence.
- **Departure advice:** Headwind also tries leaving 1 to 24 hours later. If waiting avoids Severe or No Travel weather, the main button becomes **Leave at 3:45 PM** (plans that departure), and a second button still lets you **Start now**.
- **Route list** like a maps app: travel time, miles, main roads, arrival time, a "Best" or "Safest now" tag, a risk chip ("Low risk", "125 mi Severe", "75 mi No Travel") and a colored bar showing where the risk sits along the route.
- **Route details:** miles at each risk level, arrival, distance, number of rest stops, and the worst point (mile, time, conditions).

### Map
- **Route colored by risk:** blue for clear road, yellow Moderate, orange High, red Severe, black with a white strike No Travel. The other routes show in grey; tap one to select it.
- **Checkpoints you can tap** for the forecast at that point and time: wind, gusts, rain, snow and why it got its score.
- **Forecast timeline, 0 to 48 hours:** play it or drag it. The weather shading moves hour by hour, and a marker on each route shows where that truck would be at that hour.
- **Weather layers button:** shade the map by risk, wind or rain + snow, or turn shading off. Each layer shows its legend.
- **Rest breaks and truck parking** drawn on the route.
- **Day and night map:** switches to night after 6 PM, or by hand.

### Drive mode
- **Start Route X** opens drive mode on the chosen route.
- **On a phone it follows the GPS.** On a computer, or when location is off, it plays the trip instead (preview) at 60×, 240× or 900×, with pause. One link switches between the two ("Use my GPS" / "Play the trip").
- **Road sign at the top**, readable at a glance: green "Keep rolling", orange "Slow down ahead", red "Stop at New Castle Parking Area", blue for rest breaks. Under it, the next hazard: "Severe weather in 144 mi, at 3:22 PM".
- **Where to stop:** the last rest area or truck parking at least 2 miles before the bad weather, and how long to wait there for it to clear. "I'm parked" starts the wait.
- **Alerts** for hazards ahead, a forecast that got worse and rest breaks due. Each shows as a colored card, sounds a chime and is read aloud in an English voice. One tap mutes them.
- **Hours of service:** drive time left today and when the next break is due (30-minute break after 8 h of driving, 10-hour reset after 11 h).
- **Bottom strip:** miles left, route, clock and a red **Exit** button. Drag it up for the risk bar by mile, hours of service and **Replan from here**, which plans again from the truck's position with the hours already driven.
- **Hands off:** the screen stays on while driving (Wake Lock) and nothing in drive mode needs typing.

### More
- **Voice co-driver (optional):** a round mic button opens a voice pill. An OpenAI Realtime voice keeps the driver company, checks in after a quiet stretch and reads new route alerts out loud. It only repeats facts the app gave it. It is off unless the server has an `OPENAI_API_KEY`; the key never reaches the browser (the server hands out a secret that expires in 10 minutes, max 6 calls per visitor per hour).
- **Share a trip:** the whole trip lives in the link. A dispatcher plans on a laptop and sends the link; the driver's phone opens the same plan.
- **Works offline:** installable as an app (PWA). The last plan is saved and stays readable with no signal.
- **Demo storm:** real weather is often calm. Add `&scenario=demo-storm` to any trip link to put a made-up winter storm on the corridor and see the wait, stop and alert flow. The trip then carries a "Demo storm" tag. Normal use never shows it.
- **Phone, tablet and computer:** bottom sheet with three heights on phones and portrait tablets, collapsible side panel on wider screens.

---

## Run it locally

You need Python 3.11+ and Node 20+. No API keys are needed.

```bash
# 1. API
cd backend
python -m venv .venv
.venv/Scripts/activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
python manage.py runserver 8000

# 2. Web app, in a second terminal
cd frontend
npm install
npm run dev                   # http://localhost:5173 (sends /api to :8000)
```

Optional settings go in a `.env` file at the repo root (copy `.env.example`):

| Variable | What it does |
|---|---|
| `TOMTOM_API_KEY` | Uses TomTom's truck routing (weight-aware, truck-legal roads) instead of OSRM |
| `TRUCK_MAX_MPH` | Speed cap for OSRM routes (default 65) |
| `OPENAI_API_KEY` | Turns on the voice co-driver |
| `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `CORS_ALLOWED_ORIGINS` | Usual Django settings |

### Tests

```bash
cd backend && pytest          # 88 tests: risk bands, load rules, ranking, ETAs, rests, drive alerts, API
cd frontend && npm test       # 14 tests: formatting, share links, alert voice choice
```

---

## How it works

```
Plan form ──► POST /api/plan
               ├─ 3 routes (TomTom truck mode, or OSRM with a truck speed cap)
               ├─ checkpoints every 10/25/50 mi, with an ETA at each (rests included)
               ├─ Open-Meteo hourly forecast at each checkpoint, at its ETA
               ├─ risk per checkpoint ─► miles by risk ─► ranking ─► verdict
               ├─ departure advice (leave 1-24 h later?)
               └─ corridor heatmap, 49 hourly frames (0-48 h)

Drive mode ──► POST /api/drive/status every 2.5 s
               (stateless: the app sends the route, position and time)
               └─ hazard ahead, what to do, where to stop, alerts
```

### API

| Endpoint | Purpose |
|---|---|
| `GET /api/health` | Status and which routing provider is in use |
| `GET /api/places?q=` | Place search for the form |
| `POST /api/plan` | Plans a trip: routes, checkpoints, risk, ranking, verdict, heatmap |
| `POST /api/drive/status` | Drive mode: next hazard, action, stop, alerts |
| `POST /api/copilot/session` | Short-lived secret for the optional voice co-driver |

### Where things live

| Piece | File |
|---|---|
| Risk rules (wind, rain, snow, load) | `backend/routing/risk.py` |
| Checkpoints and ETAs | `backend/routing/sampling.py`, `models.py`, `hos.py` |
| Ranking, verdict, departure advice | `backend/routing/recommend.py` |
| Three routes (and building a third) | `backend/routing/routes.py`, `providers/routing_*.py` |
| Forecast lookup and caching | `backend/routing/providers/weather.py`, `weather_window.py` |
| Corridor heatmap | `backend/routing/corridor.py`, `planner.py` |
| Drive mode logic | `backend/routing/drive.py` |
| Plan screen | `frontend/src/plan/` |
| Drive screen, preview, GPS, voice alerts | `frontend/src/drive/`, `frontend/src/lib/cab.ts` |
| Map, heatmap, trucks on the timeline | `frontend/src/map/TripMap.tsx`, `frontend/src/lib/heatmap.ts` |
| Bottom sheet / side panel | `frontend/src/ui/Sheet.tsx` |

### Risk rules

| | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | < 25 | 25–34 | 35–44 | 45–54 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10–0.25 | 0.25–0.50 | 0.50–1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5–1.0 | 1.0–2.0 | 2.0–3.0 | > 3.0 |

**Load rules:** wind of 45–54 mph with more than 30,000 lb is No Travel; wind of 35–44 mph with more than 40,000 lb is Severe. A checkpoint takes the worst of wind (after the load rule), rain and snow. Each checkpoint covers half the distance to its neighbours, so the miles at each risk level add up to the route length.

**Ranking:** fewest No Travel miles, then fewest Severe, then fewest High, then lowest average risk, then shortest travel time. The brief lists Severe first; No Travel goes ahead of it so a route through No Travel weather can never win on Severe miles alone.

---

## Assumptions and choices

- **Wind** is the sustained 10 m wind. Gusts are shown but not scored, because the thresholds read as sustained speeds.
- **Band edges:** the lower bound of each band is included (25 mph is Moderate). The top band uses ">" for rain and snow and "≥" for wind, as written in the brief.
- **Forecast at the ETA:** each checkpoint reads the forecast hour that covers the truck's arrival (a 10:20 pass reads the 11:00 value).
- **Load** is cargo weight. For TomTom routing the vehicle weight is cargo plus a 35,000 lb tractor-trailer.
- **Hours of service:** 30-minute break after 8 h of driving, 10-hour reset after 11 h. Rests are added to the ETAs and drawn on the map. The 14-hour on-duty window is not modelled.
- **Truck speed:** OSRM uses a car profile, so each segment is capped at 65 mph.
- **The third route:** when the routing service returns fewer than three, a third is forced through a via point placed to the side of the main route. It is rejected if it overlaps the others by more than 80%, doubles back, or runs more than 40% longer.
- **Departure window:** more than 1 hour in the past or more than 7 days ahead is refused.

## Limits

- Alerts work while the app is open; there are no background push notifications.
- In live drive mode the forecast refreshes every 10 minutes; the preview keeps the planned forecast.
- The truck parking data is the 2019 U.S. DOT snapshot: public rest areas and truck lots, not private truck stop chains.
- Open-Meteo's free tier allows about 10,000 calls a day; points are snapped to a grid, batched and cached for 15 minutes.
- A forecast is a model, not a guarantee. Headwind is a planning aid; the driver decides.

## Data sources

Routing: [OSRM](https://project-osrm.org/) or [TomTom Routing API](https://developer.tomtom.com/routing-api/documentation) (truck mode) · Weather: [Open-Meteo](https://open-meteo.com/) · Place search: [Photon](https://photon.komoot.io/) · Map tiles: [OpenFreeMap](https://openfreemap.org/), © OpenStreetMap contributors · Truck parking: [U.S. DOT NTAD Truck Stop Parking](https://geodata.bts.gov/) (public domain).

## Deploy

**Hosted on Render** as one Docker web service (`Dockerfile`, `render.yaml`). The image builds the React app, then Gunicorn runs Django, which serves both the API under `/api/` and the built page (via WhiteNoise, with every other path falling back to `index.html`). Same origin, so no CORS setup.

To deploy your own copy: in Render choose **New → Blueprint**, pick this repository, and apply. `DJANGO_SECRET_KEY` is generated for you. `TOMTOM_API_KEY` and `OPENAI_API_KEY` are optional and go in the service's Environment tab. No key is stored in the repo.

The free Render plan sleeps after 15 minutes without visits, so the first load after a pause takes up to a minute.

The same image runs on any Docker host:

```bash
docker build -t headwind .
docker run -p 10000:10000 headwind   # then open http://localhost:10000
```

`vercel.json` and `api/index.py` are kept as an alternative: a Vercel project serving the page and the API as a Python function.
