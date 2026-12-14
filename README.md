# Headwind · weather-aware truck routing

Headwind answers the three questions a driver has about weather:

1. **Should I leave, and on which road?** Three route options. Each route shows the weather the truck will meet at each checkpoint at the time it gets there. The app then gives one verdict: go, wait a few hours, or hold.
2. **What's coming?** In drive mode, the next stretch of High, Severe or No Travel weather, timed again from where the truck is now.
3. **Where do I stop?** The last truck stop or rest area before the bad weather, and how long to wait there for it to clear.

React + Vite + TypeScript on the front, Django + DRF on the back. There is no database: each request is computed from live routing and forecast APIs.

## Run it

```bash
# API (Python 3.11+)
cd backend
python -m venv .venv && .venv/Scripts/activate   # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
python manage.py runserver 8000

# Web (Node 20+), in a second terminal
cd frontend
npm install
npm run dev            # http://localhost:5173, proxies /api to :8000
```

Tests: `pytest` in `backend/` (83 tests) and `npm test` in `frontend/` (10 tests).

No keys are needed. `TOMTOM_API_KEY` in `.env` (see `.env.example`) switches routing to TomTom's truck mode.

## How it works

```
form ──► POST /api/plan ──► 3 routes (TomTom truck / OSRM)
                         ──► checkpoints every 10/25/50 mi, ETA at each (with rests)
                         ──► Open-Meteo hourly forecast at each checkpoint's ETA
                         ──► risk per checkpoint ──► miles by risk ──► ranking
                         ──► corridor heatmap, 49 hourly frames (0-48 h)
drive mode ──► POST /api/drive/status every 2.5 s (stateless: the client sends
               the route's checkpoints and stops) ──► hazard, action, alerts
```

| Piece | Where |
|---|---|
| Risk rules (wind, rain, snow, load) | `backend/routing/risk.py` |
| Checkpoints and ETAs | `sampling.py`, `models.py`, `hos.py` |
| Ranking, explanation, departure advice | `recommend.py` |
| Three routes (and forcing a third) | `routes.py`, `providers/routing_*.py` |
| Corridor heatmap lattice | `corridor.py`, `planner.py` |
| Drive mode: hazard, stop, wait, alerts | `drive.py` |
| Map, heatmap, trucks on the slider | `frontend/src/map/TripMap.tsx`, `lib/heatmap.ts` |
| Drive screen, simulation, GPS, voice | `frontend/src/drive/` |

### Risk rules

| | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | < 25 | 25-34 | 35-44 | 45-54 | ≥ 55 |
| Rain (in/hr) | < 0.10 | 0.10-0.25 | 0.25-0.50 | 0.50-1.00 | > 1.00 |
| Snow (in/hr) | < 0.5 | 0.5-1.0 | 1.0-2.0 | 2.0-3.0 | > 3.0 |

Load rules: wind 45-54 mph with more than 30,000 lb is No Travel; wind 35-44 mph with more than 40,000 lb is Severe. A checkpoint takes the worst of wind (after load), rain and snow.

### Recommendation

Routes are ranked by, in order: fewest **No Travel** miles, fewest Severe miles, fewest High miles, lowest average risk, shortest travel time. The spec lists Severe first. No Travel goes ahead of it because a route that crosses No Travel weather should never win on Severe miles alone.

Each checkpoint covers half the distance to its neighbours, so miles by risk add up to the route length. The verdict says why the winner won, in one line ("0 No Travel miles vs 100 on Route A").

**Departure advice.** The forecast already has every checkpoint hour by hour, so the API also tries leaving 1 to 24 hours later. When waiting avoids Severe or No Travel weather, the verdict leads with "Wait 4 h, then roll" and offers to plan that departure.

## Assumptions and choices

- **Wind** is the sustained 10 m wind. Gusts are shown but not scored, because the spec's thresholds read as sustained speeds.
- **Band edges:** the lower bound of each band is included (25 mph is Moderate). The top band uses ">" for rain and snow and "≥" for wind, as written in the spec.
- **Forecast at the ETA:** each checkpoint uses the forecast hour the truck is in when it passes (the next full hour, so a 10:20 pass reads the 11:00 value).
- **Load** is cargo weight. For TomTom routing the vehicle weight is cargo plus a 35,000 lb tractor-trailer.
- **Hours of service:** a 30-minute break after 8 h of driving and a 10-hour reset after 11 h. Rests are added to ETAs and drawn on the map. The 14-hour on-duty window is not modelled.
- **Truck speed:** OSRM is a car profile, so each segment is capped at 65 mph (`TRUCK_MAX_MPH`).
- **Three routes:** routing APIs often return only one or two alternatives. A third is forced through a via point placed sideways from the main route. It is rejected if it overlaps the others by more than 80%, doubles back on itself, or runs more than 40% longer.
- **Departure window:** the past (more than 1 h ago) and more than 7 days ahead are refused. Open-Meteo forecasts reach 16 days, and long trips need the extra room.

## Beyond the spec

- **Drive mode**, built for a phone or tablet on the dash: one screen with large type and no typing. It shows "here now", the next hazard with miles and minutes, and one action to take. New alerts sound a chime and are read aloud (speechSynthesis); one tap mutes them. The screen stays awake (Wake Lock). The theme switches to night on its own after 6 PM.
- **Where to stop:** 1,915 public rest areas and truck parking sites from the U.S. DOT (BTS/FHWA NTAD Truck Stop Parking, public domain) are bundled, so no keyed POI API is needed. Headwind picks the last one at least 2 miles before the hazard and estimates the wait until the road ahead clears.
- **Drive Route X now** follows the phone's GPS. On a computer, or when location is off, Headwind plays the trip instead at 60×, 240× or 900×. The simulated driver follows hours of service, pulls into the recommended stop and waits out the weather.
- **Demo storm:** real weather is often calm, so a demo link puts a made-up winter storm on the corridor to show the hazard flow: add `&scenario=demo-storm` to any trip link (the trip then shows a "Demo storm" tag). The storm is pinned to the clock, so planning a later start finds it gone. Normal use never shows it.
- **Share trip:** the whole trip lives in the URL. A dispatcher can plan on a laptop and text the link to the driver, whose phone opens the same plan.
- **Offline:** installable PWA. The last plan is saved and stays readable with no signal.
- **Replan from here:** one tap plans again from the truck's position, with the hours already driven.
- **Voice co-driver (optional):** a small button in the bottom-right corner opens a voice pill. It calls an OpenAI Realtime voice that keeps the driver company: it asks about their day, family and plans, checks in after a quiet stretch, and reads every new route alert out loud. It only repeats weather and stops the app gave it. The server keeps the API key and hands the browser a secret that expires in 10 minutes; audio goes straight from the browser to OpenAI over WebRTC. Each visitor gets at most 6 calls an hour. Without `OPENAI_API_KEY` the button says the co-driver is off and the device voice reads alerts as before.

## Limits

- Alerts work while the app is open. There are no background push notifications.
- Live drive mode refreshes the forecast every 10 minutes; simulated drives keep the planned forecast so the storm stays put.
- The truck parking data is the 2019 federal snapshot: it has public rest areas and truck lots, not private truck stop chains.
- Open-Meteo's free tier allows about 10,000 calls a day. Points are snapped to a grid, batched and cached for 15 minutes.
- Weather forecasts are models, not guarantees. Headwind is a planning aid; the driver decides.

## Data sources

Routing: [TomTom Routing API](https://developer.tomtom.com/routing-api/documentation) (truck) or [OSRM](https://project-osrm.org/) · Weather: [Open-Meteo](https://open-meteo.com/) · Places: [Photon](https://photon.komoot.io/) · Map: [OpenFreeMap](https://openfreemap.org/), © OpenStreetMap contributors · Truck parking: [U.S. DOT NTAD](https://geodata.bts.gov/).

## Deploy

One Vercel project serves the static frontend and the Django API as a Python function (`api/index.py`, routed by `vercel.json`). Same origin, so no CORS. Set `DJANGO_SECRET_KEY` and, optionally, `TOMTOM_API_KEY` and `OPENAI_API_KEY` (see `.env.example`). No key is stored in the repo.
