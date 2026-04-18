export type FlightVariant = "network" | "incoming" | "resolved";

export type Airport = {
  code: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  trafficWeight: number;
};

export type FlightAnchor = {
  lat: number;
  lng: number;
};

export type FlightBlueprint = {
  id: string;
  callsign: string;
  departure: Airport;
  arrival: Airport;
  departureTime: number;
  cruiseAltitudeFt: number;
  detourDegrees: number;
  detourSide: -1 | 0 | 1;
  colorHue: number;
  variant: FlightVariant;
};

export type FlightWaypoint = {
  lat: number;
  lng: number;
  altitudeFt: number;
  altitude: number;
  timestamp: number;
};

export type FlightPlan = {
  id: string;
  callsign: string;
  departure: Airport;
  arrival: Airport;
  departureTime: number;
  arrivalTime: number;
  cruiseAltitudeFt: number;
  distanceKm: number;
  durationMinutes: number;
  waypoints: FlightWaypoint[];
  color: string;
  accentColor: string;
  variant: FlightVariant;
  blueprint: FlightBlueprint;
};

export type FlightConflict = {
  flightId: string;
  otherFlightId: string;
  timestamp: number;
  distanceKm: number;
  altitudeDeltaFt: number;
  severity: "medium" | "high";
  waypointIndex: number;
};

export type AdjustmentResult = {
  original: FlightPlan;
  adjusted: FlightPlan;
  originalConflicts: FlightConflict[];
  adjustedConflicts: FlightConflict[];
  strategy: string;
  score: number;
};

export type AdvisoryAction = {
  kind: "maintain" | "altitude" | "timing" | "routing";
  label: string;
  detail: string;
};

export type CoordinationAdvisory = {
  flightId: string;
  callsign: string;
  route: string;
  status: "cleared" | "needs-coordination";
  severity: "medium" | "high";
  timeWindow: string;
  conflictCountBefore: number;
  conflictCountAfter: number;
  otherAction: AdvisoryAction;
  outcome: string;
};

export type ResolutionPlaybook = {
  incomingSummary: string;
  incomingActions: AdvisoryAction[];
  impactedFlights: CoordinationAdvisory[];
};

export type AircraftPoint = {
  id: string;
  flightId: string;
  callsign: string;
  lat: number;
  lng: number;
  altitude: number;
  altitudeFt: number;
  color: string;
  variant: FlightVariant;
};
