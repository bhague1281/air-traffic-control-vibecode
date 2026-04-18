import { Component, type ReactNode, useEffect, useMemo, useRef } from "react";
import Globe from "react-globe.gl";
import { getFlightPositionAtTime } from "../lib/flightPlanning";
import type { FlightPlan } from "../lib/types";

type FlightGlobeProps = {
  flights: FlightPlan[];
  incoming: FlightPlan;
  resolved: FlightPlan;
  selectedFlightId: string | null;
  simulationTime: number;
  onSelectFlight: (flightId: string) => void;
};

type GlobePathDatum = FlightPlan & {
  dashLength: number;
  dashGap: number;
  dashAnimateTime: number;
};

type GlobeErrorBoundaryProps = {
  fallback: ReactNode;
  children: ReactNode;
};

type GlobeErrorBoundaryState = {
  hasError: boolean;
};

class GlobeErrorBoundary extends Component<
  GlobeErrorBoundaryProps,
  GlobeErrorBoundaryState
> {
  state: GlobeErrorBoundaryState = {
    hasError: false,
  };

  static getDerivedStateFromError() {
    return {
      hasError: true,
    };
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }

    return this.props.children;
  }
}

function hasWebGlSupport() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  try {
    const canvas = document.createElement("canvas");

    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl") ||
          canvas.getContext("experimental-webgl")),
    );
  } catch {
    return false;
  }
}

function projectPoint(lat: number, lng: number) {
  return {
    x: ((lng + 180) / 360) * 1000,
    y: ((90 - lat) / 180) * 500,
  };
}

function GlobeFallback({
  displayFlights,
  aircraftPoints,
  selectedFlightId,
}: {
  displayFlights: GlobePathDatum[];
  aircraftPoints: NonNullable<ReturnType<typeof getFlightPositionAtTime>>[];
  selectedFlightId: string | null;
}) {
  const projectedFlights = displayFlights
    .filter((flight) => flight.variant !== "network" || flight.id === selectedFlightId)
    .concat(
      displayFlights
        .filter((flight) => flight.variant === "network" && flight.id !== selectedFlightId)
        .slice(0, 90),
    )
    .map((flight) => ({
      ...flight,
      points: flight.waypoints
        .map((waypoint) => {
          const point = projectPoint(waypoint.lat, waypoint.lng);
          return `${point.x},${point.y}`;
        })
        .join(" "),
    }));

  return (
    <div className="globe-shell globe-fallback">
      <div className="globe-legend">
        <span className="legend-chip legend-network">Network traffic</span>
        <span className="legend-chip legend-incoming">Incoming request</span>
        <span className="legend-chip legend-resolved">Resolved path</span>
      </div>

      <div className="fallback-note">
        <strong>Fallback mode</strong>
        <span>
          WebGL is unavailable in this browser session, so the airspace is
          rendered as a 2D projection instead of a 3D globe.
        </span>
      </div>

      <svg
        aria-label="Fallback air traffic map"
        className="fallback-stage"
        viewBox="0 0 1000 500"
      >
        {[0, 125, 250, 375, 500].map((y) => (
          <line
            key={`lat-${y}`}
            x1="0"
            x2="1000"
            y1={y}
            y2={y}
            className="fallback-grid-line"
          />
        ))}
        {[0, 166.66, 333.33, 500, 666.66, 833.33, 1000].map((x) => (
          <line
            key={`lng-${x}`}
            x1={x}
            x2={x}
            y1="0"
            y2="500"
            className="fallback-grid-line"
          />
        ))}

        {projectedFlights.map((flight) => (
          <polyline
            key={flight.id}
            points={flight.points}
            stroke={flight.id === selectedFlightId ? flight.accentColor : flight.color}
            strokeWidth={
              flight.id === selectedFlightId ? 3.5 : flight.variant === "network" ? 1.05 : 2.25
            }
            className={`fallback-route fallback-route-${flight.variant}`}
          />
        ))}

        {aircraftPoints.map((point) => {
          const projectedPoint = projectPoint(point.lat, point.lng);

          return (
            <circle
              key={point.id}
              cx={projectedPoint.x}
              cy={projectedPoint.y}
              fill={point.color}
              r={point.variant === "network" ? 3 : 5}
              className="fallback-aircraft"
            />
          );
        })}
      </svg>
    </div>
  );
}

export default function FlightGlobe({
  flights,
  incoming,
  resolved,
  selectedFlightId,
  simulationTime,
  onSelectFlight,
}: FlightGlobeProps) {
  const globeRef = useRef<any>(null);
  const displayFlights: GlobePathDatum[] = [
    ...flights.map((flight) => ({
      ...flight,
      dashLength: 1,
      dashGap: 0,
      dashAnimateTime: 0,
    })),
    {
      ...incoming,
      dashLength: 0.45,
      dashGap: 0.8,
      dashAnimateTime: 1400,
    },
    {
      ...resolved,
      dashLength: 0.7,
      dashGap: 0.26,
      dashAnimateTime: 2400,
    },
  ];
  const aircraftPoints = displayFlights
    .map((flight) => getFlightPositionAtTime(flight, simulationTime))
    .filter(
      (
        point,
      ): point is NonNullable<ReturnType<typeof getFlightPositionAtTime>> =>
        point !== null,
    );
  const canRenderGlobe = useMemo(() => hasWebGlSupport(), []);
  const fallback = (
    <GlobeFallback
      aircraftPoints={aircraftPoints}
      displayFlights={displayFlights}
      selectedFlightId={selectedFlightId}
    />
  );

  useEffect(() => {
    if (!canRenderGlobe || !globeRef.current) {
      return;
    }

    const controls = globeRef.current.controls();

    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.28;
    controls.enablePan = false;

    globeRef.current.pointOfView(
      {
        altitude: 2.1,
        lat: 20,
        lng: -25,
      },
      1200,
    );
  }, [canRenderGlobe]);

  if (!canRenderGlobe) {
    return fallback;
  }

  return (
    <GlobeErrorBoundary fallback={fallback}>
      <div className="globe-shell">
        <div className="globe-legend">
          <span className="legend-chip legend-network">Network traffic</span>
          <span className="legend-chip legend-incoming">Incoming request</span>
          <span className="legend-chip legend-resolved">Resolved path</span>
        </div>
        <Globe
          ref={globeRef}
          backgroundColor="rgba(0,0,0,0)"
          showAtmosphere
          atmosphereColor="#7fb2ff"
          atmosphereAltitude={0.16}
          showGraticules
          graticulesColor="rgba(176, 214, 255, 0.16)"
          pathsData={displayFlights}
          pathPoints="waypoints"
          pathPointLat={(point: FlightPlan["waypoints"][number]) => point.lat}
          pathPointLng={(point: FlightPlan["waypoints"][number]) => point.lng}
          pathPointAlt={(point: FlightPlan["waypoints"][number]) => point.altitude}
          pathColor={(flight: GlobePathDatum) =>
            flight.id === selectedFlightId ? flight.accentColor : flight.color
          }
          pathStroke={(flight: GlobePathDatum) =>
            flight.id === selectedFlightId ? 1.18 : flight.variant === "network" ? 0.36 : 0.82
          }
          pathResolution={2}
          pathDashLength={(flight: GlobePathDatum) => flight.dashLength}
          pathDashGap={(flight: GlobePathDatum) => flight.dashGap}
          pathDashAnimateTime={(flight: GlobePathDatum) => flight.dashAnimateTime}
          pathLabel={(flight: GlobePathDatum) =>
            `
              <div class="globe-tooltip">
                <strong>${flight.callsign}</strong><br />
                ${flight.departure.code} to ${flight.arrival.code}<br />
                Cruise ${Math.round(flight.cruiseAltitudeFt / 100)}00 ft
              </div>
            `
          }
          onPathClick={(flight: GlobePathDatum) => onSelectFlight(flight.id)}
          pointsData={aircraftPoints}
          pointLat="lat"
          pointLng="lng"
          pointAltitude="altitude"
          pointRadius={(point: NonNullable<(typeof aircraftPoints)[number]>) =>
            point.variant === "network" ? 0.09 : 0.135
          }
          pointColor="color"
          pointResolution={14}
          pointLabel={(point: NonNullable<(typeof aircraftPoints)[number]>) =>
            `
              <div class="globe-tooltip">
                <strong>${point.callsign}</strong><br />
                ${Math.round(point.altitudeFt / 100)}00 ft
              </div>
            `
          }
          onPointClick={(point: NonNullable<(typeof aircraftPoints)[number]>) =>
            onSelectFlight(point.flightId)
          }
        />
      </div>
    </GlobeErrorBoundary>
  );
}
