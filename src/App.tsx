import { Suspense, lazy, startTransition, useEffect, useMemo, useState } from "react";
import {
  buildResolutionPlaybook,
  createIncomingFlight,
  createTrafficDataset,
  formatClock,
  resolveFlightAgainstNetwork,
  summarizeAltitude,
  summarizeDistance,
  summarizeDuration,
} from "./lib/flightPlanning";
import type { TrafficDataset } from "./lib/flightPlanning";
import type { AdjustmentResult, FlightPlan } from "./lib/types";

const TRAFFIC_SEED = 20260417;
const FlightGlobe = lazy(() => import("./components/FlightGlobe"));
const SIM_SPEED_OPTIONS = [
  { label: "1x", multiplier: 1 },
  { label: "6x", multiplier: 6 },
  { label: "18x", multiplier: 18 },
];
const EMPTY_TIME_BOUNDS = {
  start: 0,
  end: 0,
};

function createScenario(flights: FlightPlan[], seed: number): AdjustmentResult {
  const incoming = createIncomingFlight(flights, seed);

  return resolveFlightAgainstNetwork(incoming, flights);
}

export default function App() {
  const [traffic, setTraffic] = useState<TrafficDataset>(() => ({
    airports: [],
    flights: [] as FlightPlan[],
    timeBounds: EMPTY_TIME_BOUNDS,
  }));
  const [scenarioSeed, setScenarioSeed] = useState(8101);
  const [scenario, setScenario] = useState<AdjustmentResult | null>(null);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [simulationTime, setSimulationTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [speedMultiplier, setSpeedMultiplier] = useState(6);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    let cancelled = false;

    const initialize = window.setTimeout(() => {
      const nextTraffic = createTrafficDataset(TRAFFIC_SEED, 400);
      const nextScenario = createScenario(nextTraffic.flights, 8101);

      if (cancelled) {
        return;
      }

      startTransition(() => {
        setTraffic(nextTraffic);
        setScenario(nextScenario);
        setSimulationTime(nextTraffic.timeBounds.start);
        setSelectedFlightId(nextScenario.adjusted.id);
        setIsInitializing(false);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(initialize);
    };
  }, []);

  useEffect(() => {
    if (traffic.flights.length === 0) {
      return;
    }

    setScenario(createScenario(traffic.flights, scenarioSeed));
  }, [traffic.flights, scenarioSeed]);

  useEffect(() => {
    if (!isPlaying || !scenario || traffic.timeBounds.end === 0) {
      return;
    }

    const interval = window.setInterval(() => {
      setSimulationTime((currentTime) => {
        const nextTime = currentTime + speedMultiplier * 20 * 1000;

        if (nextTime > traffic.timeBounds.end) {
          return traffic.timeBounds.start + (nextTime - traffic.timeBounds.end);
        }

        return nextTime;
      });
    }, 100);

    return () => window.clearInterval(interval);
  }, [isPlaying, speedMultiplier, traffic.timeBounds.end, traffic.timeBounds.start]);

  useEffect(() => {
    if (scenario && !selectedFlightId) {
      setSelectedFlightId(scenario.adjusted.id);
    }
  }, [scenario, selectedFlightId]);

  const playbook = useMemo(() => {
    if (!scenario) {
      return null;
    }

    return buildResolutionPlaybook(
      scenario.original,
      scenario.adjusted,
      scenario.originalConflicts,
      scenario.adjustedConflicts,
      traffic.flights,
    );
  }, [scenario, traffic.flights]);

  if (isInitializing || !scenario || !playbook) {
    return (
      <div className="app-shell">
        <main className="dashboard">
          <section className="hero-card loading-card">
            <div className="eyebrow">Automated Air Traffic Control</div>
            <h1>Building the global traffic network.</h1>
            <p className="hero-copy">
              Generating 400 seeded flights, altitude-aware routes, and the
              first inbound conflict-resolution scenario.
            </p>
            <div className="loading-pulse" />
          </section>
        </main>
      </div>
    );
  }

  const selectedFlight =
    traffic.flights.find((flight) => flight.id === selectedFlightId) ||
    (scenario.original.id === selectedFlightId ? scenario.original : null) ||
    (scenario.adjusted.id === selectedFlightId ? scenario.adjusted : null) ||
    scenario.adjusted;
  const extraDistanceKm = Math.max(
    0,
    scenario.adjusted.distanceKm - scenario.original.distanceKm,
  );
  const departureShiftMinutes = Math.round(
    (scenario.adjusted.departureTime - scenario.original.departureTime) / 60000,
  );

  const regenerateScenario = () => {
    startTransition(() => {
      setScenarioSeed((seed) => seed + 1);
      setSelectedFlightId(null);
    });
  };

  const rerunResolver = () => {
    startTransition(() => {
      setScenario(resolveFlightAgainstNetwork(scenario.original, traffic.flights));
      setSelectedFlightId(scenario.adjusted.id);
    });
  };

  const commitResolution = () => {
    startTransition(() => {
      const nextFlights = [...traffic.flights.slice(1), scenario.adjusted];

      setTraffic({
        ...traffic,
        flights: nextFlights,
        timeBounds: nextFlights.reduce(
          (bounds, flight) => ({
            start: Math.min(bounds.start, flight.departureTime),
            end: Math.max(bounds.end, flight.arrivalTime),
          }),
          {
            start: Number.POSITIVE_INFINITY,
            end: Number.NEGATIVE_INFINITY,
          },
        ),
      });
      setScenarioSeed((seed) => seed + 1);
      setSelectedFlightId(scenario.adjusted.id);
    });
  };

  return (
    <div className="app-shell">
      <main className="dashboard">
        <section className="hero-card">
          <div className="eyebrow">Automated Air Traffic Control</div>
          <h1>Global routing simulation with live conflict-aware flight adjustment.</h1>
          <p className="hero-copy">
            This React prototype monitors 400 seeded flights, animates their
            positions on a pinchable globe, and tests a new inbound flight
            against active airspace occupancy before proposing a safer route.
          </p>
          <div className="metric-grid">
            <article className="metric-card">
              <span className="metric-label">Tracked flights</span>
              <strong>{traffic.flights.length}</strong>
              <span className="metric-subtle">
                Sample network plus one pending inbound request
              </span>
            </article>
            <article className="metric-card">
              <span className="metric-label">Clock</span>
              <strong>{formatClock(simulationTime)} UTC</strong>
              <span className="metric-subtle">
                Window {formatClock(traffic.timeBounds.start)}-{formatClock(traffic.timeBounds.end)}
              </span>
            </article>
            <article className="metric-card">
              <span className="metric-label">Conflict reduction</span>
              <strong>
                {scenario.originalConflicts.length} to {scenario.adjustedConflicts.length}
              </strong>
              <span className="metric-subtle">Original plan vs resolved plan</span>
            </article>
            <article className="metric-card">
              <span className="metric-label">Resolution cost</span>
              <strong>{Math.round(scenario.score)}</strong>
              <span className="metric-subtle">Weighted reroute score</span>
            </article>
          </div>
        </section>

        <section className="globe-card">
          <Suspense
            fallback={
              <div className="globe-loading">
                Preparing globe renderer and flight layers...
              </div>
            }
          >
            <FlightGlobe
              flights={traffic.flights}
              incoming={scenario.original}
              resolved={scenario.adjusted}
              selectedFlightId={selectedFlightId}
              simulationTime={simulationTime}
              onSelectFlight={setSelectedFlightId}
            />
          </Suspense>
        </section>

        <section className="panel-card controls-panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Simulation controls</div>
              <h2>Playback and scenario actions</h2>
            </div>
            <button
              className={`toggle-button ${isPlaying ? "active" : ""}`}
              onClick={() => setIsPlaying((value) => !value)}
              type="button"
            >
              {isPlaying ? "Pause clock" : "Resume clock"}
            </button>
          </div>

          <div className="speed-row">
            {SIM_SPEED_OPTIONS.map((option) => (
              <button
                key={option.label}
                className={`chip-button ${speedMultiplier === option.multiplier ? "selected" : ""}`}
                onClick={() => setSpeedMultiplier(option.multiplier)}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="action-stack">
            <button className="primary-button" onClick={regenerateScenario} type="button">
              Generate new inbound flight
            </button>
            <button className="secondary-button" onClick={rerunResolver} type="button">
              Re-run adjustment heuristic
            </button>
            <button className="secondary-button" onClick={commitResolution} type="button">
              Commit resolved path into network
            </button>
          </div>

          <div className="logic-box">
            <h3>Adjustment logic</h3>
            <p>
              The resolver checks the inbound route against space-time
              occupancy using lateral, vertical, and time windows. It then
              evaluates altitude changes, minor departure shifts, and lateral
              detours, choosing the lowest-cost route with the fewest conflicts.
            </p>
          </div>
        </section>

        <section className="panel-card scenario-panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Inbound request</div>
              <h2>{scenario.original.callsign}</h2>
            </div>
            <div className="route-pill">
              {scenario.original.departure.code} to {scenario.original.arrival.code}
            </div>
          </div>

          <div className="comparison-grid">
            <article className="comparison-card incoming-card">
              <span className="comparison-label">Original request</span>
              <strong>{summarizeAltitude(scenario.original.cruiseAltitudeFt)}</strong>
              <span className="comparison-detail">
                Depart {formatClock(scenario.original.departureTime)} UTC
              </span>
              <span className="comparison-detail">
                {summarizeDistance(scenario.original.distanceKm)} over {summarizeDuration(scenario.original.durationMinutes)}
              </span>
              <span className="comparison-warning">
                {scenario.originalConflicts.length} conflicts detected
              </span>
            </article>
            <article className="comparison-card resolved-card">
              <span className="comparison-label">Resolved path</span>
              <strong>{summarizeAltitude(scenario.adjusted.cruiseAltitudeFt)}</strong>
              <span className="comparison-detail">
                Depart {formatClock(scenario.adjusted.departureTime)} UTC
              </span>
              <span className="comparison-detail">
                {summarizeDistance(scenario.adjusted.distanceKm)} over {summarizeDuration(scenario.adjusted.durationMinutes)}
              </span>
              <span className="comparison-success">
                {scenario.adjustedConflicts.length} conflicts after reroute
              </span>
            </article>
          </div>

          <div className="strategy-strip">
            <div>
              <span className="strategy-label">Chosen strategy</span>
              <strong>{scenario.strategy}</strong>
            </div>
            <div>
              <span className="strategy-label">Tradeoff</span>
              <strong>
                +{Math.round(extraDistanceKm)} km / {departureShiftMinutes >= 0 ? "+" : ""}
                {departureShiftMinutes} min
              </strong>
            </div>
          </div>

          <div className="conflict-list">
            <h3>Highest-risk original conflicts</h3>
            {scenario.originalConflicts.slice(0, 5).map((conflict) => (
              <div className="conflict-item" key={`${conflict.otherFlightId}-${conflict.timestamp}`}>
                <strong>{conflict.otherFlightId}</strong>
                <span>
                  {Math.round(conflict.distanceKm)} km lateral /
                  {" "}
                  {Math.round(conflict.altitudeDeltaFt)} ft vertical at {formatClock(conflict.timestamp)} UTC
                </span>
              </div>
            ))}
            {scenario.originalConflicts.length === 0 ? (
              <p className="empty-state">
                The inbound request is already conflict-free.
              </p>
            ) : null}
          </div>
        </section>

        <section className="panel-card flight-panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Selected flight</div>
              <h2>{selectedFlight.callsign}</h2>
            </div>
            <div className="route-pill">
              {selectedFlight.departure.code} to {selectedFlight.arrival.code}
            </div>
          </div>

          <div className="selected-grid">
            <div className="detail-row">
              <span>Variant</span>
              <strong>{selectedFlight.variant}</strong>
            </div>
            <div className="detail-row">
              <span>Cruise altitude</span>
              <strong>{summarizeAltitude(selectedFlight.cruiseAltitudeFt)}</strong>
            </div>
            <div className="detail-row">
              <span>Distance</span>
              <strong>{summarizeDistance(selectedFlight.distanceKm)}</strong>
            </div>
            <div className="detail-row">
              <span>Duration</span>
              <strong>{summarizeDuration(selectedFlight.durationMinutes)}</strong>
            </div>
            <div className="detail-row">
              <span>Departure</span>
              <strong>{formatClock(selectedFlight.departureTime)} UTC</strong>
            </div>
            <div className="detail-row">
              <span>Arrival</span>
              <strong>{formatClock(selectedFlight.arrivalTime)} UTC</strong>
            </div>
          </div>
        </section>

        <section className="panel-card playbook-panel">
          <div className="panel-header">
            <div>
              <div className="eyebrow">Resolution playbook</div>
              <h2>What each aircraft needs to do</h2>
            </div>
            <div className="route-pill">
              {playbook.impactedFlights.length} impacted flights
            </div>
          </div>

          <div className="playbook-summary">
            <span className="strategy-label">Primary inbound maneuver</span>
            <strong>{playbook.incomingSummary}</strong>
          </div>

          <div className="action-chip-row">
            {playbook.incomingActions.map((action) => (
              <span
                className={`action-chip action-chip-${action.kind}`}
                key={`${action.kind}-${action.label}`}
              >
                {action.label}
              </span>
            ))}
          </div>

          <div className="playbook-grid">
            {playbook.impactedFlights.map((advisory) => (
              <article
                className={`advisory-card advisory-card-${advisory.status}`}
                key={advisory.flightId}
              >
                <div className="advisory-header">
                  <div>
                    <span className="comparison-label">{advisory.callsign}</span>
                    <strong>{advisory.route}</strong>
                  </div>
                  <span className={`status-pill status-pill-${advisory.status}`}>
                    {advisory.status === "cleared"
                      ? "No extra change needed"
                      : "Secondary coordination needed"}
                  </span>
                </div>

                <div className="advisory-metrics">
                  <div className="advisory-metric">
                    <span>Before</span>
                    <strong>{advisory.conflictCountBefore}</strong>
                  </div>
                  <div className="advisory-metric">
                    <span>After</span>
                    <strong>{advisory.conflictCountAfter}</strong>
                  </div>
                  <div className="advisory-metric">
                    <span>Window</span>
                    <strong>{advisory.timeWindow}</strong>
                  </div>
                </div>

                <div className="advisory-block">
                  <span className="strategy-label">Other aircraft instruction</span>
                  <strong>{advisory.otherAction.label}</strong>
                  <span className="comparison-detail">{advisory.otherAction.detail}</span>
                </div>

                <div className="advisory-block">
                  <span className="strategy-label">Outcome</span>
                  <span className="comparison-detail">{advisory.outcome}</span>
                </div>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
