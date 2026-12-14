# Guion del Loom (5 a 10 min)

Para Miguel: se graba en inglés porque lo evalúa el equipo de Spotter. Habla con tus palabras, no leas. Cada bloque dice qué mostrar en pantalla y la idea a decir. Total: unos 8 minutos.

---

## 1. What it is (0:00-0:40)

**Screen:** the app open on desktop, empty form.

"This is Headwind, my take on weather-aware truck routing. I built it around the driver, not around the map. It answers three questions: should I leave, and on which road? What's coming? And where do I stop?"

## 2. Plan a real trip (0:40-2:00)

**Screen:** type Denver, then Salt Lake City; 42,000 lb; click *Check my routes*.

- "Three routes come back. For each one the backend places a checkpoint every 25 miles, works out when the truck reaches it, including the 30-minute break and the 11-hour limit, and reads the hourly forecast for that place and that hour. Not the weather now: the weather when the truck gets there."
- Point at a ticket: "Each route reads like a scale ticket: miles of No Travel, Severe, High, Moderate and Low, plus a strip of the route colored by risk."
- Point at the verdict: "The recommendation follows the spec's order, with one addition: No Travel miles count first. A route that crosses No Travel should never win on Severe miles."

## 3. The storm (2:00-3:45)

**Screen:** the same trip link with `&scenario=demo-storm` added (keep it open in a second tab).

- "Real weather is calm today, so I made a demo link with a made-up storm, tagged "Demo storm", to show the hard case."
- Verdict: "Now it says *wait 4 hours, then roll*. Because every checkpoint has the forecast hour by hour, the API also tries leaving later, and here waiting avoids all Severe and No Travel weather."
- Press play on the slider: "This is the 48-hour heatmap along the corridor. Each frame is a small image, so scrubbing is only a texture swap on the GPU and stays smooth. The lettered markers show where a truck on each route would be at that hour."
- Click a red checkpoint: wind, gusts, the load rule. "At 42,000 pounds, 40 mph of wind becomes Severe."

## 4. Drive mode (3:45-6:00)

**Screen:** pick a route, press *Drive Route B now*. On a computer it plays the trip; set 240×.

- "This is the screen for the dash. Big type, no typing, three things: what the weather is here, what's coming, and what to do."
- When the alert drops: "New alerts chime and are read aloud, once each. One tap mutes them. The screen stays awake."
- "Here it tells me to stop at Rifle Rest Area, the last rest area before the storm, and roughly how long to wait. The stops come from the federal truck parking dataset, built into the app."
- Switch to 900×: the truck parks on its own, waits, then moves on. "The simulated driver also follows hours of service."
- Show *Replan from here* and the night colors.

## 5. Phone and dispatcher (6:00-6:45)

**Screen:** the browser in phone size (or your phone), then *Share trip*.

- "It works on a phone or an iPad. And the whole trip lives in the link: a dispatcher plans it on a laptop and texts it to the driver."

## 6. Code and choices (6:45-8:15)

**Screen:** the repo: `risk.py`, `recommend.py`, `drive.py`, then the README.

- "The rules are plain functions with tests: every band edge, the load rules, the ranking, the alerts and the choice of stop. 83 backend tests and 10 frontend tests."
- "No database. Drive mode is stateless: the phone sends the route with each request, so any server can answer."
- "The choices I had to make, like sustained wind versus gusts or how band edges are read, are in the README with the reason for each."
- "Limits, honestly: alerts only work while the app is open, and without a TomTom key routing uses OSRM with a 65 mph truck cap."

## 7. Close (8:15-8:30)

"That's Headwind. Thanks for watching, and I'd be glad to walk through any part of it."
