import { GameMode, Player } from './types';

export const BASE_TOP_LEFT_POINTS = [13, 14, 15, 16, 17, 18] as const;
export const BASE_TOP_RIGHT_POINTS = [19, 20, 21, 22, 23, 24] as const;
export const BASE_BOTTOM_LEFT_POINTS = [12, 11, 10, 9, 8, 7] as const;
export const BASE_BOTTOM_RIGHT_POINTS = [6, 5, 4, 3, 2, 1] as const;

export interface BoardViewLayout {
  rotated: boolean;
  topLeft: number[];
  topRight: number[];
  bottomLeft: number[];
  bottomRight: number[];
  topBarSide: Player;
  bottomBarSide: Player;
  topBearOffSide: Player;
  bottomBearOffSide: Player;
}

/**
 * In Long Narde, players sit face-to-face: when the viewer plays as Black,
 * the board rotates 180 degrees so Black's head (point 12) sits in the
 * top-right corner and Black's home (18..13) sits in the bottom-right corner.
 */
export function shouldRotateBoardForViewer(
  mode: GameMode,
  viewerSide: Player
): boolean {
  return mode === 'long' && viewerSide === 'black';
}

/**
 * Maps a visual slot index (1..24 in standard White-bottom orientation)
 * to the canonical point index (1..24) under 180-degree rotation.
 * Note: ((index + 11) % 24) + 1 is an involution (f(f(x)) === x).
 */
export function mapVisualToCanonicalPoint(
  visualIndex: number,
  rotated: boolean
): number {
  if (!rotated) return visualIndex;
  return ((visualIndex + 11) % 24) + 1;
}

export function getBoardViewLayout(
  mode: GameMode,
  viewerSide: Player
): BoardViewLayout {
  const rotated = shouldRotateBoardForViewer(mode, viewerSide);

  return {
    rotated,
    topLeft: BASE_TOP_LEFT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated)
    ),
    topRight: BASE_TOP_RIGHT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated)
    ),
    bottomLeft: BASE_BOTTOM_LEFT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated)
    ),
    bottomRight: BASE_BOTTOM_RIGHT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated)
    ),
    topBarSide: rotated ? 'white' : 'black',
    bottomBarSide: rotated ? 'black' : 'white',
    topBearOffSide: rotated ? 'white' : 'black',
    bottomBearOffSide: rotated ? 'black' : 'white',
  };
}
