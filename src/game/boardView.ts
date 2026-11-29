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
 * Both Long Narde and Short Backgammon orient the board so the viewer's own home
 * and bear-off tray are always in the bottom-right corner:
 * - Long Narde (Black): 180-degree rotation ((slot + 11) % 24) + 1 puts Black's head (12)
 *   top-right and Black's home (18..13) bottom-right.
 * - Short Backgammon (Black): 25 - slot puts Black's start (1) top-right, White's home (6..1)
 *   top-right, and Black's home (19..24) bottom-right, moving top-right -> top-left -> bottom-left -> bottom-right.
 */
export function shouldRotateBoardForViewer(
  _mode: GameMode,
  viewerSide: Player
): boolean {
  return viewerSide === 'black';
}

/**
 * Maps a visual slot index (1..24 in standard White-bottom orientation)
 * to the canonical point index (1..24) for the viewer's side and game mode.
 */
export function mapVisualToCanonicalPoint(
  visualIndex: number,
  rotated: boolean,
  mode: GameMode = 'long'
): number {
  if (!rotated) return visualIndex;
  if (mode === 'short') {
    return 25 - visualIndex;
  }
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
      mapVisualToCanonicalPoint(slot, rotated, mode)
    ),
    topRight: BASE_TOP_RIGHT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated, mode)
    ),
    bottomLeft: BASE_BOTTOM_LEFT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated, mode)
    ),
    bottomRight: BASE_BOTTOM_RIGHT_POINTS.map((slot) =>
      mapVisualToCanonicalPoint(slot, rotated, mode)
    ),
    topBarSide: rotated ? 'white' : 'black',
    bottomBarSide: rotated ? 'black' : 'white',
    topBearOffSide: rotated ? 'white' : 'black',
    bottomBearOffSide: rotated ? 'black' : 'white',
  };
}
