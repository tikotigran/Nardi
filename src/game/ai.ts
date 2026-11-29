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

const SHORT_POINT_WEIGHTS: Record<number, number> = {
  1: 10,
  2: 14,
  3: 17,
  4: 20,
  5: 25,
  6: 16,
  7: 19,
  8: 13,
  9: 10,
  10: 9,
  11: 8,
  12: 8,
};

function getPointIndexForRemaining(
  mode: 'short' | 'long',
  player: Player,
  rem: number
): number {
  if (mode === 'short') {
    return player === 'white' ? rem : 25 - rem;
  }
  if (player === 'white') return rem;
  return rem <= 12 ? rem + 12 : rem - 12;
}

function countDirectHitRollsShort(
  state: GameState,
  targetPoint: number,
  hitter: Player
): number {
  const targetRemForHitter = getRemainingDistance('short', hitter, targetPoint);
  // Count how many dice rolls (out of 36) hit targetPoint directly or via an open combo
  const canOccupyStep = (remFromEnd: number): boolean => {
    if (remFromEnd < 1 || remFromEnd > 24) return false;
    const ptIdx = getPointIndexForRemaining('short', hitter, remFromEnd);
    const pt = state.points[ptIdx];
    return pt.owner === hitter || pt.count <= 1;
  };

  let hitCombos = 0;
  for (let d1 = 1; d1 <= 6; d1++) {
    for (let d2 = 1; d2 <= 6; d2++) {
      let hits = false;

      if (state.bar[hitter] > 0) {
        const entry1 = 25 - d1;
        const entry2 = 25 - d2;
        if (targetRemForHitter === entry1 || targetRemForHitter === entry2) {
          hits = true;
        } else if (
          targetRemForHitter === entry1 - d2 &&
          canOccupyStep(entry1)
        ) {
          hits = true;
        } else if (
          targetRemForHitter === entry2 - d1 &&
          canOccupyStep(entry2)
        ) {
          hits = true;
        } else if (d1 === d2) {
          // Doubles from bar
          for (let k = 1; k <= 4; k++) {
            const stepRem = 25 - d1 * k;
            if (stepRem === targetRemForHitter) {
              let pathClear = true;
              for (let m = 1; m < k; m++) {
                if (!canOccupyStep(25 - d1 * m)) {
                  pathClear = false;
                  break;
                }
              }
              if (pathClear) {
                hits = true;
                break;
              }
            }
          }
        }
      } else {
        // Check checkers on board
        for (let p = 1; p <= 24 && !hits; p++) {
          const pt = state.points[p];
          if (pt.owner !== hitter || pt.count === 0) continue;
          const hitterRem = getRemainingDistance('short', hitter, p);
          const dist = hitterRem - targetRemForHitter;
          if (dist <= 0) continue;
          if (dist === d1 || dist === d2) {
            hits = true;
          } else if (
            dist === d1 + d2 &&
            (canOccupyStep(hitterRem - d1) || canOccupyStep(hitterRem - d2))
          ) {
            hits = true;
          } else if (d1 === d2 && dist <= d1 * 4 && dist % d1 === 0) {
            const steps = dist / d1;
            let pathClear = true;
            for (let m = 1; m < steps; m++) {
              if (!canOccupyStep(hitterRem - d1 * m)) {
                pathClear = false;
                break;
              }
            }
            if (pathClear) hits = true;
          }
        }
      }

      if (hits) hitCombos++;
    }
  }
  return hitCombos;
}

function evaluateShortBackgammonHard(state: GameState, aiPlayer: Player): number {
  const opp = otherPlayer(aiPlayer);
  let score = 0;

  // 1. Checkers borne off & pip race
  score += state.borneOff[aiPlayer] * 50;
  score -= state.borneOff[opp] * 50;

  const aiPip = getPipCount(state, aiPlayer);
  const oppPip = getPipCount(state, opp);

  // Determine contact & extreme positions
  let maxAiRem = 0;
  let minOppFromAiPerspective = 25;
  let oppMaxRem = 0;
  const oppCountsByAiRem = new Array<number>(26).fill(0);

  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner === aiPlayer && pt.count > 0) {
      const rem = getRemainingDistance('short', aiPlayer, p);
      if (rem > maxAiRem) maxAiRem = rem;
    } else if (pt.owner === opp && pt.count > 0) {
      const oppRem = getRemainingDistance('short', opp, p);
      if (oppRem > oppMaxRem) oppMaxRem = oppRem;
      const posInAiRem = 25 - oppRem;
      oppCountsByAiRem[posInAiRem] += pt.count;
      if (posInAiRem < minOppFromAiPerspective) {
        minOppFromAiPerspective = posInAiRem;
      }
    }
  }

  const hasContact =
    state.bar[aiPlayer] > 0 ||
    state.bar[opp] > 0 ||
    maxAiRem >= minOppFromAiPerspective;

  score += (oppPip - aiPip) * (hasContact ? 0.65 : 1.2);

  // Home board closed-point strength for both sides
  const aiHomePoints = getHomePoints('short', aiPlayer);
  const oppHomePoints = getHomePoints('short', opp);
  let aiHomeMadeCount = 0;
  let oppHomeMadeCount = 0;
  for (const hp of aiHomePoints) {
    if (state.points[hp].owner === aiPlayer && state.points[hp].count >= 2) {
      aiHomeMadeCount++;
    }
  }
  for (const hp of oppHomePoints) {
    if (state.points[hp].owner === opp && state.points[hp].count >= 2) {
      oppHomeMadeCount++;
    }
  }

  // 2. Bar advantage & hitting in opponent's home / board
  score += state.bar[opp] * (34 + aiHomeMadeCount * 11);
  score -= state.bar[aiPlayer] * (46 + oppHomeMadeCount * 9);

  // Reward having all checkers inside home board when approaching bear-off
  let outsideHomeCount = 0;
  let outsideHomePipPenalty = 0;
  for (let rem = 7; rem <= 24; rem++) {
    const ptIdx = getPointIndexForRemaining('short', aiPlayer, rem);
    const pt = state.points[ptIdx];
    if (pt.owner === aiPlayer && pt.count > 0) {
      outsideHomeCount += pt.count;
      outsideHomePipPenalty += pt.count * (rem - 6);
    }
  }
  if (state.bar[aiPlayer] === 0 && outsideHomeCount === 0) {
    score += 42;
  } else if (maxAiRem <= 10 && state.bar[aiPlayer] === 0) {
    score -= outsideHomePipPenalty * 0.9;
  }

  // 3. Points made, primes trapping opponent checkers, anchors & exact blot risk
  let primeStreak = 0;
  let maxPrime = 0;
  let trappedOppBehindCurrent = state.bar[opp];
  const homePointCounts = new Array<number>(7).fill(0);

  for (let rem = 1; rem <= 24; rem++) {
    trappedOppBehindCurrent += oppCountsByAiRem[rem];
    const ptIdx = getPointIndexForRemaining('short', aiPlayer, rem);
    const pt = state.points[ptIdx];

    if (rem <= 6 && pt.owner === aiPlayer) {
      homePointCounts[rem] = pt.count;
    }

    if (pt.owner === aiPlayer && pt.count >= 2) {
      primeStreak++;
      if (primeStreak > maxPrime) maxPrime = primeStreak;

      // Key point value (5, 4, bar-point 7, 3, 2, 1, anchors)
      if (rem <= 12) {
        score += SHORT_POINT_WEIGHTS[rem] ?? 8;
      } else if (rem >= 19) {
        // Defensive anchor in opponent's home
        if (hasContact) {
          score += rem === 20 ? 17 : rem === 19 || rem === 21 ? 14 : 11;
        }
      } else {
        score += 5;
      }

      // Bonus for prime streak blocking opponent checkers behind it
      if (hasContact && primeStreak >= 2 && trappedOppBehindCurrent > 0) {
        const trapFactor = Math.min(3, trappedOppBehindCurrent) * 0.55 + 0.6;
        if (primeStreak >= 6) score += 26 * trapFactor;
        else if (primeStreak === 5) score += 17 * trapFactor;
        else if (primeStreak === 4) score += 11 * trapFactor;
        else if (primeStreak === 3) score += 6 * trapFactor;
        else score += 2.5 * trapFactor;
      }

      // Avoid burying excessive checkers on deep 1/2 points or stacking 6+ early
      if (hasContact && rem <= 2 && pt.count > 3) {
        score -= (pt.count - 3) * 4.5;
      }
      if (hasContact && rem > 2 && pt.count > 5) {
        score -= (pt.count - 5) * 2.5;
      }
    } else {
      primeStreak = 0;

      if (pt.owner === aiPlayer && pt.count === 1) {
        // Exposed blot: evaluate exact 36-roll hit probability
        if (hasContact) {
          const hitRolls = countDirectHitRollsShort(state, ptIdx, opp);
          const oppHomeFactor = 1 + oppHomeMadeCount * 0.24;
          const lossValue = rem * 1.15 + 10;
          score -= (hitRolls / 36) * lossValue * oppHomeFactor * 2.1;

          // Extra penalty for leaving blot inside opponent's home or on key home slots when opp on bar
          if (state.bar[opp] > 0 && rem >= 19) {
            score -= 8;
          }
          if (rem <= 6 && hitRolls > 0) {
            score -= 6;
          }
        }
      }
    }
  }

  if (hasContact && maxPrime >= 5) {
    score += maxPrime === 6 ? 28 : 14;
  }

  // Reward threatening/unprotected opponent blots in AI's home and outer board
  if (hasContact) {
    for (let rem = 1; rem <= 24; rem++) {
      const ptIdx = getPointIndexForRemaining('short', aiPlayer, rem);
      const pt = state.points[ptIdx];
      if (pt.owner === opp && pt.count === 1) {
        const oppRem = getRemainingDistance('short', opp, ptIdx);
        const aiHitRolls = countDirectHitRollsShort(state, ptIdx, aiPlayer);
        if (aiHitRolls > 0) {
          score += (aiHitRolls / 36) * (oppRem * 0.5 + 8);
        }
      }
    }
  }

  // Optimal bear-off distribution when all checkers are in home (avoid deep gaps)
  if (!hasContact && outsideHomeCount === 0) {
    for (let rem = 1; rem <= 5; rem++) {
      if (homePointCounts[rem] === 0 && homePointCounts[rem + 1] > 2) {
        score -= 3;
      }
    }
    // Slight preference to clear high points smoothly and avoid odd singletons on 6/5
    if (homePointCounts[6] % 2 === 1 && homePointCounts[5] === 0) {
      score -= 2;
    }
  }

  return score;
}

function evaluateLongNardeHard(state: GameState, aiPlayer: Player): number {
  const opp = otherPlayer(aiPlayer);
  let score = 0;

  // 1. Borne off & pip race
  score += state.borneOff[aiPlayer] * 56;
  score -= state.borneOff[opp] * 56;

  const aiPip = getPipCount(state, aiPlayer);
  const oppPip = getPipCount(state, opp);
  score += (oppPip - aiPip) * 0.85;

  // Map opponent checkers into AI's remaining-distance coordinate (1..24) to detect trapped checkers
  let aiCheckerCountOnBoard = 0;
  let aiRemSum = 0;
  let minAiRem = 25;
  let maxAiRem = 0;

  let curBlockLen = 0;
  let bestBlockScore = 0;
  let oppBehindCount = 0;

  // Compute opponent remaining distances for each canonical point
  const oppCountsByOppRem = new Array<number>(25).fill(0);
  for (let p = 1; p <= 24; p++) {
    const pt = state.points[p];
    if (pt.owner === opp && pt.count > 0) {
      const oppRem = getRemainingDistance('long', opp, p);
      oppCountsByOppRem[oppRem] += pt.count;
    }
  }

  // Walk AI's path from head (rem=24) down to bear-off (rem=1)
  for (let rem = 24; rem >= 1; rem--) {
    const ptIdx = getPointIndexForRemaining('long', aiPlayer, rem);
    const pt = state.points[ptIdx];
    const oppRemHere = getRemainingDistance('long', opp, ptIdx);

    // Count how many opponent checkers have NOT yet passed ptIdx (oppRem > oppRemHere)
    oppBehindCount = 0;
    for (let r = oppRemHere + 1; r <= 24; r++) {
      oppBehindCount += oppCountsByOppRem[r];
    }

    if (pt.owner === aiPlayer && pt.count > 0) {
      aiCheckerCountOnBoard += pt.count;
      aiRemSum += rem * pt.count;
      if (rem < minAiRem) minAiRem = rem;
      if (rem > maxAiRem) maxAiRem = rem;

      curBlockLen++;

      // Value continuous blocks (walls up to 6-in-a-row) especially ahead of opponent checkers
      if (curBlockLen >= 2) {
        const capped = Math.min(6, curBlockLen);
        const trapBonus = oppBehindCount > 0 ? 1.45 : 0.45;
        const stepBonus =
          capped === 6
            ? 24
            : capped === 5
            ? 14
            : capped === 4
            ? 8.5
            : capped === 3
            ? 4.5
            : 2;
        bestBlockScore += stepBonus * trapBonus;
      }

      // Positional advancement: reward home and pre-home consolidation
      if (rem <= 6) {
        score += pt.count * 10.5;
        // Coverage of all home points speeds up bearing off without wasting pips
        score += 4.5;
      } else if (rem <= 12) {
        score += pt.count * 4.2;
      } else if (rem <= 18) {
        score += pt.count * 1.4;
      }

      // Discourage giant dead stacks outside the home/head
      if (rem < 24 && pt.count > 4) {
        score -= (pt.count - 4) * 2.2;
      }
    } else {
      curBlockLen = 0;
    }
  }

  score += bestBlockScore;

  // 2. Smart head deployment: avoid stranding too many checkers on the head
  const headIdx = aiPlayer === 'white' ? 24 : 12;
  const headCount =
    state.points[headIdx].owner === aiPlayer ? state.points[headIdx].count : 0;
  if (headCount > 0) {
    score -= headCount * 2.1;
    if (headCount > 6 && minAiRem <= 12) {
      score -= (headCount - 6) * 2.8;
    }
  }

  // 3. Uniform advancement: penalize wide checker spread / stragglers far behind the pack
  if (aiCheckerCountOnBoard > 0) {
    const avgRem = aiRemSum / aiCheckerCountOnBoard;
    const span = maxAiRem - minAiRem;
    score -= span * 0.45;

    // Penalize checkers stuck in the last quadrant once the bulk is nearing home
    if (avgRem < 13) {
      for (let rem = 19; rem <= 24; rem++) {
        const ptIdx = getPointIndexForRemaining('long', aiPlayer, rem);
        const pt = state.points[ptIdx];
        if (pt.owner === aiPlayer && pt.count > 0) {
          score -= pt.count * (rem - 16) * 0.85;
        }
      }
    }
  }

  // 4. Respect opponent's walls: penalize getting trapped behind a 4..6-point opponent wall
  let oppStreak = 0;
  let aiBehindOppWallPenalty = 0;
  for (let oppRem = 24; oppRem >= 1; oppRem--) {
    const ptIdx = getPointIndexForRemaining('long', opp, oppRem);
    const pt = state.points[ptIdx];
    if (pt.owner === opp && pt.count > 0) {
      oppStreak++;
      if (oppStreak >= 4) {
        const aiRemHere = getRemainingDistance('long', aiPlayer, ptIdx);
        let aiBehind = 0;
        for (let r = aiRemHere + 1; r <= 24; r++) {
          const idx = getPointIndexForRemaining('long', aiPlayer, r);
          if (state.points[idx].owner === aiPlayer) {
            aiBehind += state.points[idx].count;
          }
        }
        if (aiBehind > 0) {
          aiBehindOppWallPenalty += oppStreak * Math.min(4, aiBehind) * 0.9;
        }
      }
    } else {
      oppStreak = 0;
    }
  }
  score -= aiBehindOppWallPenalty;

  return score;
}

function scoreState(
  state: GameState,
  aiPlayer: Player,
  difficulty: AIDifficulty
): number {
  if (state.borneOff[aiPlayer] >= 15) return 100000;
  if (difficulty === 'hard') {
    return state.config.mode === 'short'
      ? evaluateShortBackgammonHard(state, aiPlayer)
      : evaluateLongNardeHard(state, aiPlayer);
  }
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
    const baseScore = scoreState(c.finalState, aiPlayer, difficulty);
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
