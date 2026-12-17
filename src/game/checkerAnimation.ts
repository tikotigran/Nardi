import { GameState, Player } from './types';

export type CheckerLocation = number | 'bar' | 'off';

export interface CheckerFlightSpec {
  id: string;
  owner: Player;
  from: CheckerLocation;
  to: CheckerLocation;
  sourceStackIndex: number;
  destStackIndex: number;
  durationMs: number;
  isHitFlight?: boolean;
}

let flightCounter = 0;

function nextFlightId(): string {
  flightCounter += 1;
  return `cf_${flightCounter}`;
}

interface SideDelta {
  losses: Array<{ loc: CheckerLocation; count: number; prevCount: number }>;
  gains: Array<{ loc: CheckerLocation; count: number; nextCount: number }>;
  totalLost: number;
  totalGained: number;
}

function computeSideDelta(
  prev: GameState,
  next: GameState,
  side: Player
): SideDelta {
  const losses: SideDelta['losses'] = [];
  const gains: SideDelta['gains'] = [];
  let totalLost = 0;
  let totalGained = 0;

  for (let p = 1; p <= 24; p++) {
    const prevCount = prev.points[p]?.owner === side ? prev.points[p].count : 0;
    const nextCount = next.points[p]?.owner === side ? next.points[p].count : 0;
    const diff = nextCount - prevCount;
    if (diff < 0) {
      losses.push({ loc: p, count: -diff, prevCount });
      totalLost += -diff;
    } else if (diff > 0) {
      gains.push({ loc: p, count: diff, nextCount });
      totalGained += diff;
    }
  }

  const prevBar = prev.bar[side] ?? 0;
  const nextBar = next.bar[side] ?? 0;
  if (nextBar < prevBar) {
    losses.push({ loc: 'bar', count: prevBar - nextBar, prevCount: prevBar });
    totalLost += prevBar - nextBar;
  } else if (nextBar > prevBar) {
    gains.push({ loc: 'bar', count: nextBar - prevBar, nextCount: nextBar });
    totalGained += nextBar - prevBar;
  }

  const prevOff = prev.borneOff[side] ?? 0;
  const nextOff = next.borneOff[side] ?? 0;
  if (nextOff < prevOff) {
    losses.push({ loc: 'off', count: prevOff - nextOff, prevCount: prevOff });
    totalLost += prevOff - nextOff;
  } else if (nextOff > prevOff) {
    gains.push({ loc: 'off', count: nextOff - prevOff, nextCount: nextOff });
    totalGained += nextOff - prevOff;
  }

  return { losses, gains, totalLost, totalGained };
}

/**
 * Pure detector comparing two consecutive GameStates and returning smooth checker flight specs.
 * - Handles point->point, bar->point, point->off, undo (point->point / off->point), and hit blots (point->bar).
 * - Returns [] on game resets, mode switches, or bulk jumps (> 1 checker moved per side) to avoid bogus flights.
 */
export function detectCheckerFlights(
  prev: GameState | null | undefined,
  next: GameState | null | undefined,
  durationMs: number
): CheckerFlightSpec[] {
  if (!prev || !next) return [];
  if (prev.config.mode !== next.config.mode) return [];
  // Ignore round resets / rematch transitions where turnNumber drops or resets
  if (next.turnNumber < prev.turnNumber) return [];
  if (next.turnNumber - prev.turnNumber > 1) return [];

  const clampedDuration = Math.max(100, Math.min(1000, Math.round(durationMs)));
  const whiteDelta = computeSideDelta(prev, next, 'white');
  const blackDelta = computeSideDelta(prev, next, 'black');

  if (whiteDelta.totalLost === 0 && blackDelta.totalLost === 0) {
    return [];
  }

  // Only animate clean 1-checker moves (plus optional 1 opponent hit-blot to bar)
  if (
    whiteDelta.totalLost > 1 ||
    whiteDelta.totalGained > 1 ||
    blackDelta.totalLost > 1 ||
    blackDelta.totalGained > 1
  ) {
    return [];
  }

  if (
    whiteDelta.totalLost !== whiteDelta.totalGained ||
    blackDelta.totalLost !== blackDelta.totalGained
  ) {
    return [];
  }

  const flights: CheckerFlightSpec[] = [];
  const bothMoved = whiteDelta.totalLost === 1 && blackDelta.totalLost === 1;

  const pushForSide = (side: Player, delta: SideDelta) => {
    if (delta.totalLost !== 1 || delta.losses.length !== 1 || delta.gains.length !== 1) {
      return;
    }
    const loss = delta.losses[0];
    const gain = delta.gains[0];
    if (loss.loc === gain.loc) return;
    const isHitFlight = bothMoved && gain.loc === 'bar';

    flights.push({
      id: nextFlightId(),
      owner: side,
      from: loss.loc,
      to: gain.loc,
      sourceStackIndex: Math.max(0, loss.prevCount - 1),
      destStackIndex: Math.max(0, gain.nextCount - 1),
      durationMs: isHitFlight
        ? Math.max(100, Math.round(clampedDuration * 0.92))
        : clampedDuration,
      ...(isHitFlight ? { isHitFlight: true } : {}),
    });
  };

  pushForSide('white', whiteDelta);
  pushForSide('black', blackDelta);

  return flights;
}

/**
 * Returns a lookup map of destination slots whose top checker should be hidden while flying.
 */
export function buildHiddenCheckerSlots(
  flights: CheckerFlightSpec[]
): Map<string, number> {
  const hidden = new Map<string, number>();
  for (const flight of flights) {
    if (typeof flight.to === 'number') {
      const key = `pt:${flight.to}:${flight.owner}`;
      hidden.set(key, (hidden.get(key) ?? 0) + 1);
    } else if (flight.to === 'bar') {
      const key = `bar:${flight.owner}`;
      hidden.set(key, (hidden.get(key) ?? 0) + 1);
    }
  }
  return hidden;
}
