import { REACTION_STICKER_URLS } from './reactions';
import { ActiveSkinAssets } from './skinShop';

// Module-level decoded image cache keeps active skin bitmaps hot in RAM so
// checkers and rolling dice never flash a blank frame or re-decode textures.
const decodedImageCache = new Map<string, HTMLImageElement>();
const decodePromiseCache = new Map<string, Promise<boolean>>();
const preloadedSignatureSet = new Set<string>();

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

export function getSkinAssetSignature(assets?: ActiveSkinAssets): string {
  const urls = collectSkinAssetUrls(assets);
  if (urls.length === 0) return '';
  return urls.sort().join('\n');
}

export function preloadImageUrl(url?: string): Promise<boolean> {
  if (!url || typeof Image === 'undefined') {
    return Promise.resolve(false);
  }
  const existingPromise = decodePromiseCache.get(url);
  if (existingPromise) {
    return existingPromise;
  }

  const img = new Image();
  img.decoding = 'sync';
  decodedImageCache.set(url, img);

  const promise = new Promise<boolean>((resolve) => {
    const finish = (ok: boolean) => {
      resolve(ok);
    };

    const startDecode = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(
          () => finish(true),
          () => finish(img.complete && img.naturalWidth > 0)
        );
      } else {
        finish(img.complete && img.naturalWidth > 0);
      }
    };

    img.src = url;
    if (img.complete) {
      if (img.naturalWidth > 0) {
        startDecode();
      } else {
        finish(false);
      }
      return;
    }

    img.addEventListener('load', () => startDecode(), { once: true });
    img.addEventListener('error', () => finish(false), { once: true });
    if (typeof img.decode === 'function') {
      // Trigger decode early in parallel without rejecting unhandled promises.
      img.decode().catch(() => {});
    }
  });

  decodePromiseCache.set(url, promise);
  return promise;
}

export function preloadSkinAssets(assets?: ActiveSkinAssets): Promise<void> {
  if (!assets) return Promise.resolve();
  const signature = getSkinAssetSignature(assets);
  if (!signature) return Promise.resolve();
  if (preloadedSignatureSet.has(signature)) {
    return Promise.resolve();
  }
  preloadedSignatureSet.add(signature);
  const urls = collectSkinAssetUrls(assets);
  return Promise.all(urls.map((url) => preloadImageUrl(url))).then(() => undefined);
}

export function isSkinImageCached(url?: string): boolean {
  if (!url) return false;
  const img = decodedImageCache.get(url);
  return Boolean(img && img.complete && img.naturalWidth > 0);
}

let reactionsPreloaded = false;

/**
 * Preloads and keeps all 24 reaction sticker images decoded in memory once
 * so avatars and the reaction picker never flash blank frames during matches.
 */
export function preloadReactionStickersOnce(): void {
  if (reactionsPreloaded || typeof Image === 'undefined') return;
  reactionsPreloaded = true;
  Object.values(REACTION_STICKER_URLS).forEach((url) => {
    void preloadImageUrl(url);
  });
}
