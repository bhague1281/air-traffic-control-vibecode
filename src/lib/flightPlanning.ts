import { AIRPORTS } from "../data/airports";
import { createRng, pickOne, pickWeighted, randomBetween } from "./random";
import type {
  AdjustmentResult,
  AircraftPoint,
  Airport,
  FlightAnchor,
  FlightBlueprint,
  FlightConflict,
  FlightPlan,
} from "./types";

const EARTH_RADIUS_KM = 6371;
const POINTS_PER_ROUTE = 40;
const BASE_TIME = Date.UTC(2026, 3, 17, 0, 0, 0);
const SEPARATION_DISTANCE_KM = 110;
const SEPARATION_ALTITUDE_FT = 1200;
const TIME_CONFLICT_WINDOW_MS = 7 * 60 * 1000;

export type TrafficDataset = {
  airports: Airport[];
  flights: FlightPlan[];
  timeBounds: {
    start: number;
    end: number;
  };
};

type CandidateAdjustment = {
  plan: FlightPlan;
  strategy: string;
};

function toRadians(value: number) {
  return (value * Math.PI) / 180;
}

function toDegrees(value: number) {
  return (value * 180) / Math.PI;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

function lerp(start: number, end: number, amount: number) {
  return start + (end - start) * amount;
}

function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function normalizeVector([x, y, z]: [number, number, number]) {
  const magnitude = Math.sqrt(x * x + y * y + z * z);

  if (magnitude === 0) {
    return [0, 0, 0] as [number, number, number];
  }

  return [x / magnitude, y / magnitude, z / magnitude] as [
    number,
    number,
    number,
  ];
}

function vectorFromLatLng(lat: number, lng: number) {
  const latRad = toRadians(lat);
  const lngRad = toRadians(lng);

  return [
    Math.cos(latRad) * Math.cos(lngRad),
    Math.cos(latRad) * Math.sin(lngRad),
    Math.sin(latRad),
  ] as [number, number, number];
}

function latLngFromVector([x, y, z]: [number, number, number]) {
  return {
    lat: toDegrees(Math.asin(z)),
    lng: toDegrees(Math.atan2(y, x)),
  };
}

function crossProduct(
  [ax, ay, az]: [number, number, number],
  [bx, by, bz]: [number, number, number],
) {
  return [
    ay * bz - az * by,
    az * bx - ax * bz,
    ax * by - ay * bx,
  ] as [number, number, number];
}

function dotProduct(
  [ax, ay, az]: [number, number, number],
  [bx, by, bz]: [number, number, number],
) {
  return ax * bx + ay * by + az * bz;
}

function haversineDistanceKm(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number,
) {
  const dLat = toRadians(endLat - startLat);
  const dLng = toRadians(endLng - startLng);
  const latA = toRadians(startLat);
  const latB = toRadians(endLat);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(latA) * Math.cos(latB) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

function interpolateGreatCircle(
  start: FlightAnchor,
  end: FlightAnchor,
  amount: number,
) {
  const a = vectorFromLatLng(start.lat, start.lng);
  const b = vectorFromLatLng(end.lat, end.lng);
  const dot = clamp(dotProduct(a, b), -1, 1);
  const omega = Math.acos(dot);

  if (omega === 0) {
    return start;
  }

  const sinOmega = Math.sin(omega);
  const startFactor = Math.sin((1 - amount) * omega) / sinOmega;
  const endFactor = Math.sin(amount * omega) / sinOmega;
  const vector = normalizeVector([
    a[0] * startFactor + b[0] * endFactor,
    a[1] * startFactor + b[1] * endFactor,
    a[2] * startFactor + b[2] * endFactor,
  ]);

  return latLngFromVector(vector);
}

function createDetourWaypoint(
  departure: Airport,
  arrival: Airport,
  degrees: number,
  side: -1 | 1,
) {
  const depVector = vectorFromLatLng(departure.lat, departure.lng);
  const arrVector = vectorFromLatLng(arrival.lat, arrival.lng);
  const midpoint = normalizeVector([
    depVector[0] + arrVector[0],
    depVector[1] + arrVector[1],
    depVector[2] + arrVector[2],
  ]);
  const lateralAxis = normalizeVector(crossProduct(depVector, arrVector));
  const angle = toRadians(degrees);
  const offsetVector = normalizeVector([
    midpoint[0] * Math.cos(angle) + lateralAxis[0] * Math.sin(angle) * side,
    midpoint[1] * Math.cos(angle) + lateralAxis[1] * Math.sin(angle) * side,
    midpoint[2] * Math.cos(angle) + lateralAxis[2] * Math.sin(angle) * side,
  ]);

  return latLngFromVector(offsetVector);
}

function altitudeToGlobeOffset(altitudeFt: number) {
  return 0.0015 + altitudeFt / 2500000;
}

function altitudeProfile(progress: number, cruiseAltitudeFt: number) {
  if (progress <= 0.18) {
    return lerp(0, cruiseAltitudeFt, easeInOutCubic(progress / 0.18));
  }

  if (progress >= 0.82) {
    return lerp(
      cruiseAltitudeFt,
      0,
      easeInOutCubic((progress - 0.82) / 0.18),
    );
  }

  return cruiseAltitudeFt;
}

function createNetworkColor(cruiseAltitudeFt: number, colorHue: number) {
  const saturation = clamp(68 + (cruiseAltitudeFt - 30000) / 1200, 64, 84);
  const lightness = clamp(52 + (cruiseAltitudeFt - 30000) / 3000, 50, 66);

  return `hsl(${colorHue}, ${saturation}%, ${lightness}%)`;
}

function createAccentColor(variant: FlightBlueprint["variant"]) {
  if (variant === "incoming") {
    return "hsl(28, 95%, 66%)";
  }

  if (variant === "resolved") {
    return "hsl(153, 73%, 64%)";
  }

  return "hsl(204, 76%, 70%)";
}

function sampleCallsign(rng: () => number) {
  const airlineCodes = [
    "DAL",
    "UAL",
    "AAL",
    "BAW",
    "AFR",
    "DLH",
    "SIA",
    "UAE",
    "QFA",
    "JAL",
    "KAL",
    "ANA",
  ];

  return `${pickOne(rng, airlineCodes)}${Math.floor(randomBetween(rng, 102, 986))}`;
}

function createBlueprint(
  rng: () => number,
  id: string,
  variant: FlightBlueprint["variant"],
) {
  let departure = pickWeighted(rng, AIRPORTS, (airport) => airport.trafficWeight);
  let arrival = pickWeighted(rng, AIRPORTS, (airport) => airport.trafficWeight);
  let distance = haversineDistanceKm(
    departure.lat,
    departure.lng,
    arrival.lat,
    arrival.lng,
  );

  while (departure.code === arrival.code || distance < 1000) {
    departure = pickWeighted(rng, AIRPORTS, (airport) => airport.trafficWeight);
    arrival = pickWeighted(rng, AIRPORTS, (airport) => airport.trafficWeight);
    distance = haversineDistanceKm(
      departure.lat,
      departure.lng,
      arrival.lat,
      arrival.lng,
    );
  }

  const detourDegrees = distance > 3200 && rng() > 0.55 ? randomBetween(rng, 2, 5.8) : 0;
  const detourSide = detourDegrees > 0 ? (rng() > 0.5 ? 1 : -1) : 0;
  const cruiseBands = [28000, 30000, 32000, 34000, 36000, 38000, 40000, 42000];

  return {
    id,
    callsign: sampleCallsign(rng),
    departure,
    arrival,
    departureTime: BASE_TIME + randomBetween(rng, 0, 11 * 60 * 60 * 1000),
    cruiseAltitudeFt: pickOne(rng, cruiseBands),
    detourDegrees,
    detourSide,
    colorHue: randomBetween(rng, 190, 230),
    variant,
  } satisfies FlightBlueprint;
}

function createAnchors(blueprint: FlightBlueprint) {
  const anchors: FlightAnchor[] = [
    { lat: blueprint.departure.lat, lng: blueprint.departure.lng },
  ];

  if (blueprint.detourDegrees > 0 && blueprint.detourSide !== 0) {
    anchors.push(
      createDetourWaypoint(
        blueprint.departure,
        blueprint.arrival,
        blueprint.detourDegrees,
        blueprint.detourSide,
      ),
    );
  }

  anchors.push({ lat: blueprint.arrival.lat, lng: blueprint.arrival.lng });

  return anchors;
}

function describeStrategy(blueprint: FlightBlueprint, original: FlightBlueprint) {
  const changes: string[] = [];

  if (blueprint.cruiseAltitudeFt !== original.cruiseAltitudeFt) {
    const delta = blueprint.cruiseAltitudeFt - original.cruiseAltitudeFt;
    changes.push(`${delta > 0 ? "climb" : "descend"} ${Math.abs(delta)} ft`);
  }

  if (blueprint.departureTime !== original.departureTime) {
    const delta = Math.round((blueprint.departureTime - original.departureTime) / 60000);
    changes.push(`${delta > 0 ? "delay" : "advance"} ${Math.abs(delta)} min`);
  }

  if (
    blueprint.detourDegrees !== original.detourDegrees ||
    blueprint.detourSide !== original.detourSide
  ) {
    if (blueprint.detourDegrees === 0 || blueprint.detourSide === 0) {
      changes.push("remove detour");
    } else {
      changes.push(
        `${blueprint.detourSide > 0 ? "east" : "west"} offset ${blueprint.detourDegrees.toFixed(1)} deg`,
      );
    }
  }

  return changes.length > 0 ? changes.join(" + ") : "retain original route";
}

export function buildFlightPlan(blueprint: FlightBlueprint): FlightPlan {
  const anchors = createAnchors(blueprint);
  const segmentDistances = anchors.slice(0, -1).map((anchor, index) =>
    haversineDistanceKm(
      anchor.lat,
      anchor.lng,
      anchors[index + 1].lat,
      anchors[index + 1].lng,
    ),
  );
  const totalDistanceKm = segmentDistances.reduce((sum, distance) => sum + distance, 0);
  const durationMinutes =
    totalDistanceKm / 14.25 +
    22 +
    Math.max(0, (blueprint.cruiseAltitudeFt - 32000) / 2200);
  const durationMs = durationMinutes * 60 * 1000;
  const waypoints: FlightPlan["waypoints"] = [];
  let elapsedDistance = 0;

  for (let segmentIndex = 0; segmentIndex < anchors.length - 1; segmentIndex += 1) {
    const segmentDistance = segmentDistances[segmentIndex];
    const share = segmentDistance / totalDistanceKm;
    const pointsForSegment = Math.max(
      6,
      Math.round(share * POINTS_PER_ROUTE) + (segmentIndex === anchors.length - 2 ? 1 : 0),
    );

    for (let pointIndex = 0; pointIndex < pointsForSegment; pointIndex += 1) {
      if (segmentIndex > 0 && pointIndex === 0) {
        continue;
      }

      const amount = pointIndex / (pointsForSegment - 1);
      const point = interpolateGreatCircle(
        anchors[segmentIndex],
        anchors[segmentIndex + 1],
        amount,
      );
      const routeProgress =
        (elapsedDistance + segmentDistance * amount) / totalDistanceKm;
      const altitudeFt = altitudeProfile(routeProgress, blueprint.cruiseAltitudeFt);

      waypoints.push({
        lat: point.lat,
        lng: point.lng,
        altitudeFt,
        altitude: altitudeToGlobeOffset(altitudeFt),
        timestamp: blueprint.departureTime + routeProgress * durationMs,
      });
    }

    elapsedDistance += segmentDistance;
  }

  const hue = blueprint.variant === "network" ? blueprint.colorHue : blueprint.variant === "incoming" ? 28 : 153;
  const color =
    blueprint.variant === "network"
      ? createNetworkColor(blueprint.cruiseAltitudeFt, hue)
      : `hsl(${hue}, 88%, 62%)`;

  return {
    id: blueprint.id,
    callsign: blueprint.callsign,
    departure: blueprint.departure,
    arrival: blueprint.arrival,
    departureTime: blueprint.departureTime,
    arrivalTime: blueprint.departureTime + durationMs,
    cruiseAltitudeFt: blueprint.cruiseAltitudeFt,
    distanceKm: totalDistanceKm,
    durationMinutes,
    waypoints,
    color,
    accentColor: createAccentColor(blueprint.variant),
    variant: blueprint.variant,
    blueprint,
  };
}

function createFlightCandidate(original: FlightPlan, overrides: Partial<FlightBlueprint>) {
  const blueprint: FlightBlueprint = {
    ...original.blueprint,
    ...overrides,
  };

  return buildFlightPlan(blueprint);
}

export function createTrafficDataset(seed = 20260417, count = 400): TrafficDataset {
  const rng = createRng(seed);
  const flights = Array.from({ length: count }, (_, index) =>
    buildFlightPlan(createBlueprint(rng, `FLT-${index + 1}`, "network")),
  );
  const timeBounds = flights.reduce(
    (bounds, flight) => ({
      start: Math.min(bounds.start, flight.departureTime),
      end: Math.max(bounds.end, flight.arrivalTime),
    }),
    {
      start: Number.POSITIVE_INFINITY,
      end: Number.NEGATIVE_INFINITY,
    },
  );

  return {
    airports: AIRPORTS,
    flights,
    timeBounds,
  };
}

export function createIncomingFlight(
  flights: FlightPlan[],
  seed: number,
) {
  const rng = createRng(seed);
  const reference = pickOne(rng, flights);
  const cruiseShift = pickOne(rng, [-2000, 0, 2000]);
  const departureOffset = randomBetween(rng, -6, 6) * 60 * 1000;

  return buildFlightPlan({
    ...reference.blueprint,
    id: `INBOUND-${seed}`,
    callsign: `ATC${Math.floor(randomBetween(rng, 401, 919))}`,
    departureTime: reference.departureTime + departureOffset,
    cruiseAltitudeFt: clamp(reference.cruiseAltitudeFt + cruiseShift, 28000, 42000),
    detourDegrees:
      reference.blueprint.detourDegrees > 0
        ? reference.blueprint.detourDegrees
        : randomBetween(rng, 0, 2.5),
    detourSide:
      reference.blueprint.detourDegrees > 0
        ? reference.blueprint.detourSide
        : (rng() > 0.5 ? 1 : -1),
    variant: "incoming",
    colorHue: 28,
  });
}

export function detectConflicts(
  candidate: FlightPlan,
  flights: FlightPlan[],
) {
  const conflicts: FlightConflict[] = [];
  const seenBuckets = new Set<string>();

  for (let waypointIndex = 0; waypointIndex < candidate.waypoints.length; waypointIndex += 1) {
    const point = candidate.waypoints[waypointIndex];

    for (const otherFlight of flights) {
      if (otherFlight.id === candidate.id) {
        continue;
      }

      for (let otherIndex = 0; otherIndex < otherFlight.waypoints.length; otherIndex += 1) {
        const otherPoint = otherFlight.waypoints[otherIndex];
        const timeDelta = Math.abs(point.timestamp - otherPoint.timestamp);

        if (timeDelta > TIME_CONFLICT_WINDOW_MS) {
          continue;
        }

        const altitudeDeltaFt = Math.abs(point.altitudeFt - otherPoint.altitudeFt);

        if (altitudeDeltaFt > SEPARATION_ALTITUDE_FT) {
          continue;
        }

        const distanceKm = haversineDistanceKm(
          point.lat,
          point.lng,
          otherPoint.lat,
          otherPoint.lng,
        );

        if (distanceKm > SEPARATION_DISTANCE_KM) {
          continue;
        }

        const bucket = `${otherFlight.id}:${Math.round(point.timestamp / (5 * 60 * 1000))}`;

        if (seenBuckets.has(bucket)) {
          continue;
        }

        seenBuckets.add(bucket);
        conflicts.push({
          flightId: candidate.id,
          otherFlightId: otherFlight.id,
          timestamp: point.timestamp,
          distanceKm,
          altitudeDeltaFt,
          severity:
            distanceKm < 60 && altitudeDeltaFt < 800 ? "high" : "medium",
          waypointIndex,
        });
      }
    }
  }

  return conflicts.sort((left, right) => {
    if (left.severity === right.severity) {
      return left.distanceKm - right.distanceKm;
    }

    return left.severity === "high" ? -1 : 1;
  });
}

function scoreCandidate(
  original: FlightPlan,
  candidate: FlightPlan,
  conflicts: FlightConflict[],
) {
  const conflictPenalty = conflicts.reduce((sum, conflict) => {
    return sum + (conflict.severity === "high" ? 1800 : 650);
  }, 0);
  const extraDistancePenalty = Math.max(0, candidate.distanceKm - original.distanceKm) * 0.18;
  const altitudePenalty =
    Math.abs(candidate.cruiseAltitudeFt - original.cruiseAltitudeFt) / 1000 * 14;
  const departurePenalty =
    Math.abs(candidate.departureTime - original.departureTime) / 60000 * 24;

  return conflictPenalty + extraDistancePenalty + altitudePenalty + departurePenalty;
}

function enumerateCandidates(original: FlightPlan) {
  const candidates: CandidateAdjustment[] = [];
  const uniqueKeys = new Set<string>();

  const pushCandidate = (plan: FlightPlan) => {
    const key = [
      plan.cruiseAltitudeFt,
      plan.departureTime,
      plan.blueprint.detourDegrees.toFixed(1),
      plan.blueprint.detourSide,
    ].join(":");

    if (!uniqueKeys.has(key)) {
      uniqueKeys.add(key);
      candidates.push({
        plan,
        strategy: describeStrategy(plan.blueprint, original.blueprint),
      });
    }
  };

  pushCandidate(
    createFlightCandidate(original, {
      variant: "resolved",
      colorHue: 153,
    }),
  );

  for (const altitudeShift of [-6000, -4000, -2000, 2000, 4000, 6000]) {
    pushCandidate(
      createFlightCandidate(original, {
        cruiseAltitudeFt: clamp(
          original.cruiseAltitudeFt + altitudeShift,
          28000,
          42000,
        ),
        variant: "resolved",
        colorHue: 153,
      }),
    );
  }

  for (const departureShift of [-15, -10, -5, 5, 10, 15]) {
    pushCandidate(
      createFlightCandidate(original, {
        departureTime: original.departureTime + departureShift * 60 * 1000,
        variant: "resolved",
        colorHue: 153,
      }),
    );
  }

  for (const detourDegrees of [2.5, 4, 5.5, 7]) {
    for (const detourSide of [-1, 1] as const) {
      pushCandidate(
        createFlightCandidate(original, {
          detourDegrees,
          detourSide,
          variant: "resolved",
          colorHue: 153,
        }),
      );
    }
  }

  for (const altitudeShift of [-4000, 4000]) {
    for (const detourSide of [-1, 1] as const) {
      pushCandidate(
        createFlightCandidate(original, {
          cruiseAltitudeFt: clamp(
            original.cruiseAltitudeFt + altitudeShift,
            28000,
            42000,
          ),
          departureTime: original.departureTime + 5 * 60 * 1000,
          detourDegrees: 4,
          detourSide,
          variant: "resolved",
          colorHue: 153,
        }),
      );
    }
  }

  return candidates;
}

export function resolveFlightAgainstNetwork(
  original: FlightPlan,
  flights: FlightPlan[],
): AdjustmentResult {
  const originalConflicts = detectConflicts(original, flights);
  const candidates = enumerateCandidates(original);
  let winner = candidates[0];
  let winningConflicts = detectConflicts(winner.plan, flights);
  let winningScore = scoreCandidate(original, winner.plan, winningConflicts);

  for (const candidate of candidates.slice(1)) {
    const candidateConflicts = detectConflicts(candidate.plan, flights);
    const candidateScore = scoreCandidate(original, candidate.plan, candidateConflicts);

    const candidateIsBetter =
      candidateConflicts.length < winningConflicts.length ||
      (candidateConflicts.length === winningConflicts.length &&
        candidateScore < winningScore);

    if (candidateIsBetter) {
      winner = candidate;
      winningConflicts = candidateConflicts;
      winningScore = candidateScore;
    }
  }

  return {
    original,
    adjusted: winner.plan,
    originalConflicts,
    adjustedConflicts: winningConflicts,
    strategy: winner.strategy,
    score: winningScore,
  };
}

function interpolateAircraftPoint(
  before: FlightPlan["waypoints"][number],
  after: FlightPlan["waypoints"][number],
  time: number,
) {
  const span = after.timestamp - before.timestamp;
  const amount = span === 0 ? 0 : (time - before.timestamp) / span;

  return {
    lat: lerp(before.lat, after.lat, amount),
    lng: lerp(before.lng, after.lng, amount),
    altitude: lerp(before.altitude, after.altitude, amount),
    altitudeFt: lerp(before.altitudeFt, after.altitudeFt, amount),
  };
}

export function getFlightPositionAtTime(
  flight: FlightPlan,
  simulationTime: number,
): AircraftPoint | null {
  if (
    simulationTime < flight.departureTime ||
    simulationTime > flight.arrivalTime
  ) {
    return null;
  }

  for (let index = 0; index < flight.waypoints.length - 1; index += 1) {
    const current = flight.waypoints[index];
    const next = flight.waypoints[index + 1];

    if (simulationTime >= current.timestamp && simulationTime <= next.timestamp) {
      const point = interpolateAircraftPoint(current, next, simulationTime);

      return {
        id: `${flight.id}-aircraft`,
        flightId: flight.id,
        callsign: flight.callsign,
        lat: point.lat,
        lng: point.lng,
        altitude: point.altitude,
        altitudeFt: point.altitudeFt,
        color: flight.accentColor,
        variant: flight.variant,
      };
    }
  }

  return null;
}

export function formatClock(timestamp: number) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    hour12: false,
  }).format(timestamp);
}

export function summarizeAltitude(cruiseAltitudeFt: number) {
  return `${Math.round(cruiseAltitudeFt / 100)}00 ft`;
}

export function summarizeDistance(distanceKm: number) {
  return `${Math.round(distanceKm).toLocaleString()} km`;
}

export function summarizeDuration(durationMinutes: number) {
  const hours = Math.floor(durationMinutes / 60);
  const minutes = Math.round(durationMinutes % 60);

  return `${hours}h ${minutes}m`;
}
