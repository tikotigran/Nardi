import {
  applyStepPure,
  getHomePoints,
  getLegalNextSteps,
  getPipCount,
  getRemainingDistance,
  otherPlayer,
} from './rules';
import { AIDifficulty, GameState, MoveStep, Player } from './types';

interface TurnCandidate {
  steps: MoveStep[];
  finalState: GameState;
}

function stateHash(state: GameState): string {
  const pts = state.points
    .slice(1)
    .map((p) => (p.count === 0 ? '0' : `${p.owner === 'white' ? 'w' : 'b'}${p.count}`))
    .join(',');
  return `${pts}|${state.bar.white},${state.bar.black}|${state.borneOff.white},${state.borneOff.black}`;
}

/**
 * Enumerates unique complete legal move sequences for the current AI turn.
 */
function enumerateLegalTurns(state: GameState): TurnCandidate[] {
  const results: TurnCandidate[] = [];
  const seenTerminal = new Set<string>();

  function dfs(current: GameState, path: MoveStep[]) {
    const nextSteps = getLegalNextSteps(current);
    if (nextSteps.length === 0) {
      if (path.length > 0) {
        const sig = stateHash(current);
        if (!seenTerminal.has(sig)) {
          seenTerminal.add(sig);
          results.push({ steps: path, finalState: current });
        }
      }
      return;
    }

    // Deduplicate identical (from, to) across identical remaining dice
    const seenStep = new Set<string>();
    for (const step of nextSteps) {
      const key = `${step.from}->${step.to}`;
      if (seenStep.has(key)) continue;
      seenStep.add(key);

      const next = applyStepPure(current, step);
      dfs(next, [...path, step]);
    }
  }

  dfs(state, []);
  return results;
}

function evaluateShortBackgammon(state: GameState, aiPlayer: Player): number {
  const opp = otherPlayer(aiPlayer);
  let score = 0;

  // 1. Checkers borne off & pip progress
  score += state.borneOff[aiPlayer] * 35;
  score -= state.borneOff[opp] * 35;

  const aiPip = getPipCount(state, aiPlayer);
  const oppPip = getPipCount(state, opp);
  score += (oppPip - aiPip) * 0.45;

  // 2. Opponent on the bar is strong, especially with a strong home board
  const aiHomePoints = getHomePoints('short', aiPlayer);
  let aiHomeMadeCount = 0;
  for (const hp of aiHomePoints) {
    if (state.points[hp].owner === aiPlayer && state.points[hp].count >= 2) {
      aiHomeMadeCount++;
    }
  }
  score += state.bar[opp] * (24 + aiHomeMadeCount * 6);
  score -= state.bar[aiPlayer] * 36;

  // Check if race is pure non-contact (all AI checkers ahead of all opp checkers)
  let maxAiRem = 0;
  let minOppFromAiPerspective = 25;
  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner === aiPlayer && pt.count > 0) {
      const rem = getRemainingDistance('short', aiPlayer, p);
      if (rem > maxAiRem) maxAiRem = rem;
    } else if (pt.owner === opp && pt.count > 0) {
      const oppPosInAiRem = 25 - getRemainingDistance('short', opp, p);
      if (oppPosInAiRem < minOppFromAiPerspective) {
        minOppFromAiPerspective = oppPosInAiRem;
      }
    }
  }
  const hasContact =
    state.bar[aiPlayer] > 0 ||
    state.bar[opp] > 0 ||
    maxAiRem >= minOppFromAiPerspective;

  // 3. Points made, primes, and blot safety
  let consecutiveMade = 0;
  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner === aiPlayer && pt.count > 0) {
      const rem = getRemainingDistance('short', aiPlayer, p);
      if (pt.count >= 2) {
        consecutiveMade++;
        // Bonus for making points, higher in home board & 5-point/bar-point
        const homeBonus = rem <= 6 ? 11 + (7 - rem) * 1.4 : rem <= 10 ? 7 : 4;
        score += homeBonus;
        if (consecutiveMade >= 3) {
          score += consecutiveMade * 3.5;
        }
        // Slight penalty for burying too many checkers on 1/2 points early
        if (hasContact && rem <= 2 && pt.count > 3) {
          score -= (pt.count - 3) * 3;
        }
      } else {
        consecutiveMade = 0;
        // Single blot
        if (hasContact) {
          // Check direct & indirect threat from opponent
          let directThreats = 0;
          let indirectThreats = 0;
          if (state.bar[opp] > 0 && rem >= 19) {
            directThreats += 1;
          }
          for (let q = 1; q <= 24; q++) {
            const qPt = state.points[q];
            if (qPt.owner === opp && qPt.count > 0) {
              const oppRemOfQ = getRemainingDistance('short', opp, q);
              const oppRemOfP = getRemainingDistance('short', opp, p);
              const diff = oppRemOfQ - oppRemOfP;
              if (diff >= 1 && diff <= 6) directThreats++;
              else if (diff >= 7 && diff <= 12) indirectThreats++;
            }
          }
          const blotWeight = (25 - rem) * 0.45 + 6;
          score -= directThreats * blotWeight * 1.35 + indirectThreats * blotWeight * 0.3;
        }
      }
    } else {
      consecutiveMade = 0;
    }
  }

  return score;
}

function evaluateLongNarde(state: GameState, aiPlayer: Player): number {
  const opp = otherPlayer(aiPlayer);
  let score = 0;

  score += state.borneOff[aiPlayer] * 40;
  score -= state.borneOff[opp] * 40;

  const aiPip = getPipCount(state, aiPlayer);
  const oppPip = getPipCount(state, opp);
  score += (oppPip - aiPip) * 0.65;

  // Reward advancing checkers off the Head and building multi-checker stacks & primes
  let primeStreak = 0;
  for (let rem = 24; rem >= 1; rem--) {
    const ptIdx = aiPlayer === 'white' ? rem : rem <= 12 ? rem + 12 : rem - 12;
    const pt = state.points[ptIdx];
    if (pt.owner === aiPlayer && pt.count > 0) {
      primeStreak++;
      if (rem <= 6) {
        score += pt.count * 6;
      } else if (rem <= 12) {
        score += pt.count * 2.5;
      }
      if (pt.count >= 2 && rem < 24) {
        score += 5;
      }
      if (primeStreak >= 2 && primeStreak <= 5) {
        score += primeStreak * 2.5;
      }
    } else {
      primeStreak = 0;
    }
  }

  // Slight encouragement to keep Head uncrowded
  const headIdx = aiPlayer === 'white' ? 24 : 12;
  if (state.points[headIdx].owner === aiPlayer) {
    score -= state.points[headIdx].count * 1.2;
  }

  return score;
}

function scoreState(state: GameState, aiPlayer: Player): number {
  if (state.borneOff[aiPlayer] >= 15) return 100000;
  if (state.config.mode === 'short') {
    return evaluateShortBackgammon(state, aiPlayer);
  }
  return evaluateLongNarde(state, aiPlayer);
}

export function chooseAITurnMoves(
  state: GameState,
  difficulty: AIDifficulty
): MoveStep[] {
  const aiPlayer = state.currentPlayer;
  const candidates = enumerateLegalTurns(state);
  if (candidates.length === 0) return [];
  if (candidates.length === 1) return candidates[0].steps;

  const scored = candidates.map((c) => {
    const baseScore = scoreState(c.finalState, aiPlayer);
    const noise = difficulty === 'easy' ? (Math.random() - 0.5) * 26 : 0;
    return {
      steps: c.steps,
      score: baseScore + noise,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  if (difficulty === 'easy') {
    // Pick from top 45% of candidates with bias towards higher ones
    const poolSize = Math.max(1, Math.ceil(scored.length * 0.45));
    const idx = Math.floor(Math.random() * poolSize);
    return scored[idx].steps;
  }

  return scored[0].steps;
}
