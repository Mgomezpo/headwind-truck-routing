# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite + TypeScript frontend, Django + Django REST Framework backend (required by the brief). MapLibre GL for the map. No database.

## Users

- **Primary: the truck driver**, in two situations. Parked (at a terminal, shipper or truck stop) before leaving: they plan the trip and decide whether and when to roll. Mid-route, in the cab: the phone or tablet sits in a mount, they glance at it for a second or two between looking at the road, and they can't type or read paragraphs.
- **Secondary: a dispatcher** at a desk who plans or reviews the same trip on a laptop and sends it to the driver as a link. (Confirmed by Miguel 2026-12-14; live tracking of the driver is out of scope.)
- **Evaluator:** a Spotter AI engineer who reviews the hosted app, the repo and a 5-10 min walkthrough.

## Product Purpose

Headwind helps a truck driver choose the safest route for a given load and departure time: it generates three routes, samples the forecast every 10, 25 or 50 miles at the truck's own arrival time, classifies weather risk with the brief's rules (including the load-weight rules for wind), and recommends a route. In the cab it answers three questions: should I go, what's coming, and where do I stop. Success: a driver can tell at a glance which route to take, and when to stop, without reading anything long.

## Positioning

Weather is checked where the truck will be **when it gets there**, with the legally required rests (FMCSA hours of service) pushing the arrival times out, and the load changes the verdict: a 45 mph wind is Severe for a light load and No Travel above 30,000 lb. Generic weather or navigation apps show today's weather at a place; Headwind shows the weather the driver will actually drive into, and where to wait it out.

## Operating Context

- Phone in a dash mount (portrait or landscape), iPad on a mount, or laptop for planning. Bright daylight glare and night driving both happen.
- Federal law bars truck drivers from handheld phone use while driving, so nothing in drive mode needs typing or precise taps; alerts are spoken.
- Signal drops in rural stretches: the last plan has to stay on screen.
- US only, imperial units, English UI.

## Capabilities and Constraints

- Inputs: origin, destination, departure date/time, load weight (lb). Optional: hours already driven today, sampling interval (10/25/50 mi).
- Risk thresholds and route-ranking order are fixed by the brief and must be shown exactly. No Travel miles rank first (a gap in the brief, documented).
- Weather: Open-Meteo hourly forecast (free tier: 600 calls/min). Routing: TomTom truck mode when a key is set, otherwise OSRM car routing with a 65 mph truck speed cap. Truck parking: USDOT BTS/FHWA dataset of 1,915 public rest areas and truck lots (2019), bundled.
- A clearly labelled SIMULATED storm scenario exists for demos; real forecasts are the default.
- Alerts work while the app is open; there is no background push.
- Open decision: live dispatcher tracking of the driver (needs shared state; not in this build).

## Brand Commitments

- Name: **Headwind**. Not Spotter-branded.

## Evidence on Hand

- Real data only: live forecasts, live routes, the federal truck parking dataset. No invented testimonials, users or metrics.
- Demo storm is synthetic and must be labelled SIMULATED wherever it shows.

## Product Principles

1. Glance first: the answer (go, wait, which route, where to stop) comes before the evidence.
2. Never wrong about the rules: every risk label traces to the brief's thresholds and the load rules.
3. Hands off the phone: in drive mode the app talks and the driver doesn't type.
4. Honest about uncertainty: say when the forecast is old, missing or simulated.

## Accessibility & Inclusion

- Risk is never encoded by colour alone (label and shape too). Large touch targets (at least 56 px in drive mode). Readable in glare and at night. Respect reduced-motion. WCAG 2.2 AA contrast.
