# CONTEXT

## Overview

This project is a React-based automated air traffic control prototype that visualizes a global flight network and demonstrates conflict-aware routing. The app renders a seeded set of 400 sample flights, animates them over time, and introduces a new inbound flight request that must be checked against existing airspace occupancy before it is approved.

The project is designed as an interactive simulation rather than a literal FAA-grade operations system. Its goal is to make routing, separation conflicts, and reroute decisions easy to understand in a visually rich way.

## What The App Does

The app combines three major ideas:

1. A global traffic simulation with 400 generated flights.
2. A conflict-detection and rerouting engine for a proposed inbound flight.
3. A user-facing explanation layer that shows what each affected aircraft would need to do to safely resolve a conflict.

The result is a front-end prototype that behaves like a simplified automated air traffic control dashboard.

## Product Experience

The interface is organized around a few core surfaces:

- A hero summary with traffic totals, simulation clock, conflict reduction, and route cost.
- A zoomable globe view with network traffic, an inbound request, and a resolved route overlay.
- Simulation controls for time playback, scenario regeneration, rerunning the resolver, and committing the chosen route.
- A scenario panel that compares the original inbound request against the resolved route.
- A selected-flight panel for route and timing details.
- A resolution playbook that explains how the system resolves conflicts in controller-friendly language.

When WebGL is unavailable, the app falls back to a 2D projected map so the interface still works.

## Technology Stack

- Vite
- React 18
- TypeScript
- `react-globe.gl`
- `three`

The app uses React state and effects directly rather than bringing in an additional global state manager. This keeps the prototype lightweight and makes the simulation logic easy to follow.

## Data Model

The simulation is built around a small set of core types:

- `Airport`: a weighted origin or destination with geographic coordinates.
- `FlightBlueprint`: the lightweight recipe used to generate a route before it becomes a full plan.
- `FlightPlan`: the fully materialized route with timing, distance, colors, and altitude-aware waypoints.
- `FlightWaypoint`: a lat/lng/altitude/timestamp point along a route.
- `FlightConflict`: a detected separation violation between two flights.
- `AdjustmentResult`: the original request, the adjusted route, the conflict sets, the chosen strategy, and the route score.
- `ResolutionPlaybook` and `CoordinationAdvisory`: the explanation layer used to present what each aircraft needs to do.

This model treats every route as a time-aware path, not just a line on a globe. That time dimension is what makes conflict detection and rerouting possible.

## Flight Generation

The traffic network is generated from a fixed seed so the same scenario is reproducible between reloads. Each flight is created from weighted airport selection and transformed into a great-circle route with optional detour geometry for longer trips.

Each generated plan includes:

- Departure and arrival airports
- Departure and arrival timestamps
- Cruise altitude
- Total route distance
- Duration
- Render colors
- A list of interpolated waypoints

Altitude is modeled across the route with a climb phase, cruise segment, and descent phase. That altitude profile is then converted into point altitude for both the simulation and globe rendering.

## Globe And Animation Design

The globe view renders three categories of traffic:

- Background network flights
- The proposed inbound request
- The adjusted, conflict-reduced route

Routes are rendered as waypoint paths, and aircraft positions are sampled from the flight plans at the current simulation time. The globe auto-rotates slowly and supports the interactive behavior provided by `react-globe.gl`.

To keep the app resilient, the globe component uses:

- A WebGL capability check
- A React error boundary
- A 2D fallback projection with simplified route and aircraft rendering

This makes the UI more robust in browsers or environments where the 3D renderer is unavailable or unstable.

## Conflict Detection

Conflict detection uses simplified airspace separation rules:

- Lateral threshold in kilometers
- Vertical threshold in feet
- Time window overlap in milliseconds

The engine compares the proposed inbound route against the existing network by examining time-aligned waypoint occupancy. If another flight is too close in both space and time, the system records a conflict with severity metadata and the relevant waypoint index.

This is intentionally simpler than a real-world ATC system, but it is strong enough to demonstrate route pressure, separation logic, and reroute tradeoffs.

## Resolution Strategy

When a new inbound flight is introduced, the app generates candidate alternatives and scores them. The heuristic currently explores route changes such as:

- Altitude adjustments
- Small departure-time shifts
- Lateral detours around the conflict zone

Each candidate is scored against penalties such as:

- Remaining conflicts
- Extra distance
- Delay
- Route complexity
- Altitude change cost

The app selects the lowest-cost candidate and exposes both the chosen strategy label and the before/after conflict counts.

## Resolution Playbook

One of the key UX improvements in the project is the resolution playbook. Instead of only saying that a route changed, the UI translates the result into plain-language coordination guidance.

For each impacted aircraft, the playbook can summarize:

- Whether extra coordination is needed
- The severity and timing window of the conflict
- The other aircraft instruction
- The outcome after the selected maneuver

This shifts the feature from pure visualization into a more controller-friendly explanation layer.

## Simulation Loop

The simulation clock advances on a repeating interval and wraps through the generated traffic window. Playback speed can be adjusted, and the selected flight remains inspectable while the network is in motion.

The app also supports:

- Regenerating the inbound scenario with a new seed
- Rerunning the adjustment heuristic
- Committing the resolved route into the network state

That commit flow replaces one background flight with the resolved inbound route and recalculates the global time bounds.

## Deployment

The project is configured for GitHub Pages using a GitHub Actions workflow. The workflow:

1. Checks out the repository
2. Installs dependencies with `npm ci`
3. Builds the site with `npm run build`
4. Uploads the `dist` directory as the Pages artifact
5. Deploys the artifact to GitHub Pages

Vite is configured to use a relative production base path so the built assets resolve correctly in static hosting scenarios.

## Current Boundaries

This is still a prototype. A few things are intentionally simplified:

- Traffic generation is synthetic rather than based on live aviation data.
- Conflict resolution uses heuristics rather than a full search or optimization engine.
- The playbook explains secondary aircraft actions, but those advisories are not yet all committed back into the simulation as independent route mutations.
- Airspace sectors, weather, aircraft performance envelopes, and real operational constraints are not modeled.

## Good Next Steps

If this evolves beyond prototype stage, the most natural next improvements would be:

- Editable injected flights instead of only seeded scenarios
- Direct application of secondary advisories to other aircraft
- Sector overlays and regional filtering
- Richer optimization and path search
- Historical playback and scenario scrubbing
- Real or semi-real airport/route datasets
