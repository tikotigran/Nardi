import { ActiveSkinAssets } from './skinShop';

// Module-level decoded image cache keeps active skin bitmaps hot in RAM so
// newly mounted flying checkers and rolling dice never flash a blank frame.
const decodedImageCache = new Map<string, HTMLImageElement>();

export function collectSkinAssetUrls(assets?: ActiveSkinAssets): string[] {
  if (!assets) return [];
  const raw: Array<string | undefined> = [
    assets.boardImageUrl,
    assets.boardLeftImageUrl,
    assets.boardRightImageUrl,
    assets.boardTrianglesImageUrl,
    assets.checkerImageUrl,
    assets.checkerWhiteImageUrl,
    assets.checkerBlackImageUrl,
    assets.diceImageUrl,
    ...Object.values(assets.diceWhiteFaces ?? {}),
    ...Object.values(assets.diceBlackFaces ?? {}),
  ];
  const unique = new Set<string>();
  for (const url of raw) {
    if (typeof url === 'string' && url.length > 0) {
      unique.add(url);
    }
  }
  return Array.from(unique);
}

export function preloadImageUrl(url?: string): void {
  if (!url || typeof Image === 'undefined') return;
  if (decodedImageCache.has(url)) return;
  const img = new Image();
  img.decoding = 'sync';
  img.src = url;
  decodedImageCache.set(url, img);
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {
      // Errors are surfaced by component onError handlers when rendered.
    });
  }
}

export function preloadSkinAssets(assets?: ActiveSkinAssets): void {
  if (!assets) return;
  for (const url of collectSkinAssetUrls(assets)) {
    preloadImageUrl(url);
  }
}

export function isSkinImageCached(url?: string): boolean {
  if (!url) return false;
  const img = decodedImageCache.get(url);
  return Boolean(img && img.complete && img.naturalWidth > 0);
}
