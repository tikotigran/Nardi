import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  logFirestoreError,
  waitForAuthReadyWithToken,
} from '../firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_EQUIPPED_SKINS,
  SKIN_CATALOG,
  SkinCatalogItem,
  evaluateSkinPurchase,
  formatCredits,
  formatShopCoins,
  getRoomCreditsBalance,
  getShopCoinsBalance,
  getSkinCatalogItem,
  mergeShopCatalog,
  planCreditsToCoinsExchange,
  sanitizeShopItemToCatalog,
} from '../game/skinShop';
import {
  EquippedSkinsState,
  LobbyTransportKind,
  OwnedSkinDoc,
  ShopCurrency,
  SkinCategory,
  WalletDoc,
  WalletTransactionDoc,
} from '../game/types';
import {
  createInitialWalletDoc,
  readLocalTxMap,
  readLocalWalletMap,
  writeLocalTxMap,
  writeLocalWalletMap,
} from './walletService';
import { createAdminAuditLogPayload, extractAnyTimestampMs } from './adminLogic';
import { extractFirestoreErrorCode } from './walletLogic';

const LOCAL_OWNED_SKINS_KEY = 'narde_owned_skins_v1';
const LOCAL_EQUIPPED_SKINS_KEY = 'narde_equipped_skins_v1';
const LOCAL_SHOP_ITEMS_KEY = 'narde_shop_items_v1';

export function readLocalShopItems(): SkinCatalogItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_SHOP_ITEMS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => sanitizeShopItemToCatalog(entry))
      .filter((item): item is SkinCatalogItem => Boolean(item));
  } catch {
    return [];
  }
}

export function writeLocalShopItems(items: readonly SkinCatalogItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_SHOP_ITEMS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadMergedShopCatalog(options?: { activeOnly?: boolean }): SkinCatalogItem[] {
  return mergeShopCatalog(readLocalShopItems(), options);
}

function stripUndefinedEntries<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function buildShopItemFirestorePayload(
  item: SkinCatalogItem,
  adminUid: string,
  includeCreatedAt: boolean
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: item.id,
    category: item.category,
    name: item.name.trim(),
    description: item.description.trim(),
    priceCoins: Math.trunc(item.priceCoins),
    currency: 'coins',
    isActive: item.isActive !== false,
    sortOrder: Math.trunc(item.sortOrder ?? 100),
    isDefault: Boolean(item.isDefault),
    previewImageUrl: item.previewImageUrl ? item.previewImageUrl.trim() : '',
    updatedBy: adminUid,
    updatedAt: serverTimestamp(),
  };
  if (includeCreatedAt) {
    payload.createdAt = serverTimestamp();
  }
  if (item.category === 'board') {
    if (item.boardPatch) {
      const cleanPatch = stripUndefinedEntries(item.boardPatch as Record<string, unknown>);
      if (Object.keys(cleanPatch).length > 0) {
        payload.boardPatch = cleanPatch;
      }
    }
    if (item.boardParts) {
      const cleanParts = stripUndefinedEntries(item.boardParts as Record<string, unknown>);
      delete cleanParts.bearingGroove;
      for (const intKey of ['barWidthPx', 'barOffsetPx', 'barOpacity', 'checkerGlowIntensity'] as const) {
        if (typeof cleanParts[intKey] === 'number' && Number.isFinite(cleanParts[intKey] as number)) {
          cleanParts[intKey] = Math.round(cleanParts[intKey] as number);
        }
      }
      if (cleanParts.borderGroove && typeof cleanParts.borderGroove === 'object') {
        const g = stripUndefinedEntries(cleanParts.borderGroove as Record<string, unknown>);
        if (typeof g.height === 'number' && Number.isFinite(g.height)) {
          g.height = Math.round(g.height);
        }
        cleanParts.borderGroove = g;
      }
      if (cleanParts.pointSlots && typeof cleanParts.pointSlots === 'object') {
        const p = stripUndefinedEntries(cleanParts.pointSlots as Record<string, unknown>);
        if (typeof p.height === 'number' && Number.isFinite(p.height)) {
          p.height = Math.round(p.height);
        }
        cleanParts.pointSlots = p;
      }
      if (Object.keys(cleanParts).length > 0) {
        payload.boardParts = cleanParts;
      }
    }
    if (item.previewSwatches && item.previewSwatches.length === 3) {
      payload.previewSwatches = [...item.previewSwatches];
    }
  } else if (item.category === 'checkers') {
    if (item.checkerStyle) payload.checkerStyle = item.checkerStyle;
    if (item.checkerColors) {
      const cleanColors = stripUndefinedEntries(item.checkerColors as Record<string, unknown>);
      if (Object.keys(cleanColors).length > 0) {
        payload.checkerColors = cleanColors;
      }
    }
    if (item.checkerParts) {
      const cleanParts = stripUndefinedEntries(item.checkerParts as Record<string, unknown>);
      if (Object.keys(cleanParts).length > 0) {
        payload.checkerParts = cleanParts;
      }
    }
  } else if (item.category === 'dice') {
    if (item.diceStyle) payload.diceStyle = item.diceStyle;
    if (item.diceParts) {
      const dp: Record<string, Record<string, string>> = {};
      if (item.diceParts.whiteFaces && Object.keys(item.diceParts.whiteFaces).length > 0) {
        dp.whiteFaces = { ...item.diceParts.whiteFaces };
      }
      if (item.diceParts.blackFaces && Object.keys(item.diceParts.blackFaces).length > 0) {
        dp.blackFaces = { ...item.diceParts.blackFaces };
      }
      if (Object.keys(dp).length > 0) {
        payload.diceParts = dp;
      }
    }
  }
  return payload;
}

export function subscribeToShopCatalog(
  transport: LobbyTransportKind,
  onUpdate: (mergedAll: SkinCatalogItem[], cloudDocsCount: number) => void,
  onError?: (info: { permissionDenied: boolean; message: string }) => void
): () => void {
  const initialLocal = readLocalShopItems();
  onUpdate(mergeShopCatalog(initialLocal), initialLocal.length);

  if (transport !== 'firebase') {
    return () => {};
  }

  const path = 'shop_items';
  const q = query(collection(db, path), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const dynamicItems: SkinCatalogItem[] = [];
      snapshot.forEach((docSnap) => {
        const raw = docSnap.data() as Record<string, unknown>;
        const updatedAtMs = extractAnyTimestampMs(raw.updatedAt);
        const sanitized = sanitizeShopItemToCatalog({
          ...raw,
          id: typeof raw.id === 'string' && raw.id ? raw.id : docSnap.id,
          updatedAtMs: updatedAtMs ?? undefined,
        });
        if (sanitized) dynamicItems.push(sanitized);
      });
      writeLocalShopItems(dynamicItems);
      onUpdate(mergeShopCatalog(dynamicItems), dynamicItems.length);
    },
    (error) => {
      const code = extractFirestoreErrorCode(error);
      if (code === 'permission-denied') {
        console.warn(
          '[skinShop] shop_items subscription permission-denied; falling back to local/built-in catalog until firestore.rules are published.'
        );
        onError?.({
          permissionDenied: true,
          message:
            'Каталог shop_items пока недоступен в облаке: опубликуйте обновлённые правила firestore.rules в Firebase Console (inardi-df7fc → (default) → Rules).',
        });
        return;
      }
      logFirestoreError(error, OperationType.LIST, path);
      onError?.({
        permissionDenied: false,
        message: formatShopFirestoreError(error, 'Не удалось загрузить каталог магазина.'),
      });
    }
  );
}

export async function adminSaveShopItem(params: {
  item: SkinCatalogItem;
  isNew: boolean;
  isFirebase: boolean;
  adminUid: string;
  adminEmail?: string | null;
}): Promise<{ savedItem: SkinCatalogItem; syncedToCloud: boolean; notice: string }> {
  const nowMs = Date.now();
  const savedItem: SkinCatalogItem = {
    ...params.item,
    currency: 'coins',
    priceCoins: Math.trunc(params.item.priceCoins),
    sortOrder: Math.trunc(params.item.sortOrder ?? 100),
    isActive: params.item.isActive !== false,
    updatedAtMs: nowMs,
  };

  // Always update local catalog cache so admin preview & offline fallback stay responsive
  const existingLocal = readLocalShopItems();
  const nextLocal = [
    ...existingLocal.filter((entry) => entry.id !== savedItem.id),
    savedItem,
  ];

  if (!params.isFirebase) {
    writeLocalShopItems(nextLocal);
    return {
      savedItem,
      syncedToCloud: false,
      notice: params.isNew
        ? `Скин «${savedItem.name}» добавлен локально.`
        : `Скин «${savedItem.name}» обновлён локально.`,
    };
  }

  const activeUser = await waitForAuthReadyWithToken(auth.currentUser);
  if (!activeUser) {
    throw new Error(
      'Вы не авторизованы в Firebase. Войдите как администратор (Google) и повторите сохранение.'
    );
  }
  const effectiveUid = activeUser.uid;
  const itemRef = doc(db, 'shop_items', savedItem.id);

  let stage: 'read_existing' | 'write_shop_item' | 'write_audit_log' = 'read_existing';
  let debugPayloadKeys: string[] = [];
  let debugBoardPartsKeys: string[] = [];
  let debugDocExists = false;
  let debugHasExistingCreatedAt = false;
  let debugExistingIdMatches = true;
  let debugExistingData: Record<string, unknown> | undefined = undefined;
  let debugPayload: Record<string, unknown> | undefined = undefined;
  let debugAuditPayload: Record<string, unknown> | undefined = undefined;

  try {
    const existingSnap = await getDoc(itemRef);
    const docExists = existingSnap.exists();
    debugDocExists = docExists;
    const existingData = docExists ? (existingSnap.data() as Record<string, unknown>) : undefined;
    debugExistingData = existingData;
    if (docExists && existingData && 'id' in existingData && existingData.id !== savedItem.id) {
      debugExistingIdMatches = false;
    }
    const payload = buildShopItemFirestorePayload(savedItem, effectiveUid, !docExists);
    if (docExists && existingData && 'createdAt' in existingData) {
      debugHasExistingCreatedAt = true;
    }

    debugPayload = payload;
    debugPayloadKeys = Object.keys(payload);
    if (payload.boardParts && typeof payload.boardParts === 'object') {
      debugBoardPartsKeys = Object.keys(payload.boardParts as Record<string, unknown>);
    }

    const operation = docExists ? 'update' : 'create';
    const audit = createAdminAuditLogPayload({
      action: 'shop_item_update',
      adminUid: effectiveUid,
      adminEmail: params.adminEmail ?? auth.currentUser?.email ?? null,
      details: `${docExists ? 'Обновлён' : 'Добавлен'} скин «${savedItem.name}» (${savedItem.category}, ${savedItem.priceCoins} coins, ${savedItem.isActive ? 'активен' : 'скрыт'})`.slice(0, 240),
      metadata: {
        operation,
        itemId: savedItem.id,
        category: savedItem.category,
        priceCoins: savedItem.priceCoins,
        isActive: savedItem.isActive,
        sortOrder: savedItem.sortOrder,
      },
    });

    debugAuditPayload = {
      ...audit,
      createdAt: serverTimestamp(),
    };

    stage = 'write_shop_item';
    if (docExists) {
      await updateDoc(itemRef, payload);
    } else {
      await setDoc(itemRef, payload);
    }
    writeLocalShopItems(nextLocal);

    stage = 'write_audit_log';
    await setDoc(doc(db, 'adminAuditLog', audit.logId), debugAuditPayload);
    return {
      savedItem,
      syncedToCloud: true,
      notice: docExists
        ? `Скин «${savedItem.name}» сохранён в Firestore.`
        : `Скин «${savedItem.name}» добавлен в Firestore.`,
    };
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    if (code === 'permission-denied') {
      let adminProbe: 'ok' | 'denied' | 'err' = 'err';
      try {
        await getDoc(doc(db, 'adminAuditLog', 'diag_admin_check'));
        adminProbe = 'ok';
      } catch (probeErr) {
        const probeCode = extractFirestoreErrorCode(probeErr);
        adminProbe = probeCode === 'permission-denied' ? 'denied' : 'err';
      }

      let tokenEmail = 'none';
      let tokenVerified = 'false';
      let tokenProvider = 'unknown';
      try {
        const idTokenResult = await activeUser.getIdTokenResult(false);
        tokenEmail = String(idTokenResult.claims.email ?? 'none');
        tokenVerified = String(Boolean(idTokenResult.claims.email_verified));
        tokenProvider = String(idTokenResult.signInProvider ?? 'unknown');
      } catch {
        // ignore token decode errors
      }

      const rawExistingCreatedAt = debugExistingData?.createdAt;
      const existingCreatedAtType =
        !debugDocExists
          ? 'no-doc'
          : !debugExistingData || !('createdAt' in debugExistingData)
          ? 'missing'
          : rawExistingCreatedAt === null
          ? 'null'
          : typeof rawExistingCreatedAt === 'object' &&
            'seconds' in (rawExistingCreatedAt as object)
          ? 'timestamp'
          : typeof rawExistingCreatedAt;

      const previewStr = String(savedItem.previewImageUrl ?? '');
      const previewInfo = previewStr
        ? previewStr.startsWith('data:')
          ? `data:${previewStr.length}`
          : previewStr.startsWith('/assets/')
          ? previewStr
          : `${previewStr.slice(0, 24)}:${previewStr.length}`
        : 'empty';

      const partsObj =
        savedItem.boardParts && typeof savedItem.boardParts === 'object'
          ? (savedItem.boardParts as Record<string, unknown>)
          : null;
      const leftHalf = typeof partsObj?.leftHalfImageUrl === 'string' ? partsObj.leftHalfImageUrl : '';
      const rightHalf = typeof partsObj?.rightHalfImageUrl === 'string' ? partsObj.rightHalfImageUrl : '';
      const triLayer = typeof partsObj?.trianglesLayerImageUrl === 'string' ? partsObj.trianglesLayerImageUrl : '';
      const summarizeUrl = (u: string) =>
        !u ? '' : u.startsWith('data:') ? `data:${u.length}` : u.slice(0, 48);

      const badUrlHints: string[] = [];
      if (leftHalf && leftHalf.startsWith('data:') && leftHalf.length > 180000) badUrlHints.push(`L>${leftHalf.length}`);
      if (rightHalf && rightHalf.startsWith('data:') && rightHalf.length > 180000) badUrlHints.push(`R>${rightHalf.length}`);
      if (triLayer && triLayer.startsWith('data:') && triLayer.length > 180000) badUrlHints.push(`T>${triLayer.length}`);
      if (previewStr && previewStr.startsWith('data:') && previewStr.length > 180000) badUrlHints.push(`P>${previewStr.length}`);

      const payloadBoardParts =
        debugPayload?.boardParts && typeof debugPayload.boardParts === 'object'
          ? (debugPayload.boardParts as Record<string, unknown>)
          : null;
      const existingBoardPartsKeys =
        debugExistingData?.boardParts && typeof debugExistingData.boardParts === 'object'
          ? Object.keys(debugExistingData.boardParts as Record<string, unknown>).sort()
          : [];
      const diag = {
        stage,
        path: `shop_items/${savedItem.id}`,
        adminProbe,
        tokenEmail,
        tokenVerified,
        tokenProvider,
        docExists: debugDocExists,
        hasExistingCreatedAt: debugHasExistingCreatedAt,
        existingCreatedAtType,
        existingIdMatches: debugExistingIdMatches,
        authUid: activeUser.uid,
        authEmail: activeUser.email ?? null,
        emailVerified: activeUser.emailVerified,
        payloadKeys: debugPayloadKeys,
        boardPartsKeys: debugBoardPartsKeys,
        existingBoardPartsKeys,
        leftHalf: summarizeUrl(leftHalf),
        rightHalf: summarizeUrl(rightHalf),
        trianglesLayer: summarizeUrl(triLayer),
        previewInfo,
        badUrlHints,
        barWidthPx: payloadBoardParts?.barWidthPx ?? null,
        barOffsetPx: payloadBoardParts?.barOffsetPx ?? null,
        barColor: payloadBoardParts?.barColor ?? null,
        barOpacity: payloadBoardParts?.barOpacity ?? null,
        hideDefaultPoints: payloadBoardParts?.hideDefaultPoints ?? null,
        showTrianglesLayer: payloadBoardParts?.showTrianglesLayer ?? null,
        showCheckerGlow: payloadBoardParts?.showCheckerGlow ?? null,
        checkerGlowColor: payloadBoardParts?.checkerGlowColor ?? null,
        checkerGlowIntensity: payloadBoardParts?.checkerGlowIntensity ?? null,
        showMoveBadges: payloadBoardParts?.showMoveBadges ?? null,
        borderGroove: savedItem.boardParts?.borderGroove ?? null,
        pointSlots: savedItem.boardParts?.pointSlots ?? null,
        boardPatch: savedItem.boardPatch ?? null,
        previewSwatches: savedItem.previewSwatches ?? null,
        priceCoins: savedItem.priceCoins,
        sortOrder: savedItem.sortOrder,
        nameLen: savedItem.name.length,
        descLen: savedItem.description.length,
      };
      console.error('[adminSaveShopItem] permission-denied diagnostics:', diag);
      logFirestoreError(
        error,
        stage === 'read_existing' ? OperationType.GET : OperationType.WRITE,
        `shop_items/${savedItem.id}`
      );
      const authSummary = `${tokenEmail}/${tokenVerified}/${tokenProvider}`;
      const existingKeys = debugExistingData ? Object.keys(debugExistingData).sort() : [];
      const barSummary = payloadBoardParts
        ? `w=${String(payloadBoardParts.barWidthPx)},off=${String(payloadBoardParts.barOffsetPx)},col=${String(payloadBoardParts.barColor)},op=${String(payloadBoardParts.barOpacity)},hP=${String(payloadBoardParts.hideDefaultPoints)},sT=${String(payloadBoardParts.showTrianglesLayer)}`
        : 'none';
      const glowSummary = payloadBoardParts
        ? `sG=${String(payloadBoardParts.showCheckerGlow)},gC=${String(payloadBoardParts.checkerGlowColor)},gI=${String(payloadBoardParts.checkerGlowIntensity)},sB=${String(payloadBoardParts.showMoveBadges)}`
        : 'none';
      const newPartsOnlyInPayload = debugBoardPartsKeys.filter(
        (k) => !existingBoardPartsKeys.includes(k)
      );
      const extraHints = [
        `admin:${adminProbe}`,
        `createdAtType:${existingCreatedAtType}`,
        `payloadKeys:${debugPayloadKeys.join(',') || 'none'}`,
        `existingKeys:${existingKeys.join(',') || 'none'}`,
        `partsKeys:${debugBoardPartsKeys.join(',') || 'none'}`,
        ...(existingBoardPartsKeys.length > 0
          ? [`existingPartsKeys:${existingBoardPartsKeys.join(',')}`]
          : []),
        ...(newPartsOnlyInPayload.length > 0
          ? [`addedParts:${newPartsOnlyInPayload.join(',')}`]
          : []),
        `bar:${barSummary}`,
        `glow:${glowSummary}`,
        `patch:${debugPayload?.boardPatch ? JSON.stringify(debugPayload.boardPatch) : 'none'}`,
        `swatches:${debugPayload?.previewSwatches ? JSON.stringify(debugPayload.previewSwatches) : 'none'}`,
        `groove:${savedItem.boardParts?.borderGroove ? JSON.stringify(savedItem.boardParts.borderGroove) : 'none'}`,
        `slots:${savedItem.boardParts?.pointSlots ? JSON.stringify(savedItem.boardParts.pointSlots) : 'none'}`,
        `updatedBy:${String(debugPayload?.updatedBy ?? '')}`,
        `auditLen:${String(debugAuditPayload?.details ?? '').length}`,
        `preview:${previewInfo}`,
        `price:${savedItem.priceCoins}`,
        `sort:${savedItem.sortOrder}`,
        `nameLen:${savedItem.name.length}`,
        `descLen:${savedItem.description.length}`,
        ...(leftHalf ? [`L:${summarizeUrl(leftHalf)}`] : []),
        ...(rightHalf ? [`R:${summarizeUrl(rightHalf)}`] : []),
        ...(triLayer ? [`T:${summarizeUrl(triLayer)}`] : []),
        ...(badUrlHints.length > 0 ? [`BIG:${badUrlHints.join(',')}`] : []),
      ].join(' | ');
      const detailLine = `[${stage} | ${savedItem.id} | exists:${debugDocExists ? 'yes' : 'no'} | createdAt:${debugHasExistingCreatedAt ? 'yes' : 'no'} | idOk:${debugExistingIdMatches ? 'yes' : 'no'} | parts:${debugBoardPartsKeys.length} | auth:${authSummary} | ${extraHints}]`;
      const missingRuleHint =
        stage === 'write_shop_item' && newPartsOnlyInPayload.length > 0
          ? ` Новые поля (${newPartsOnlyInPayload.join(', ')}) должны быть разрешены в isValidShopItemBoardParts (parts.size() <= 15).`
          : '';
      const targetMsg =
        stage === 'write_audit_log'
          ? 'Скин сохранён в shop_items, но нет прав Firestore для записи в adminAuditLog.'
          : `Нет прав Firestore для записи в shop_items.${missingRuleHint} Убедитесь, что вы вошли как администратор и опубликовали обновлённые правила firestore.rules в Firebase Console (inardi-df7fc → (default) → Rules).`;
      throw new Error(`${targetMsg} ${detailLine}`);
    }
    logFirestoreError(error, OperationType.WRITE, `shop_items/${savedItem.id}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось сохранить скин в Firestore.'));
  }
}

export async function adminDeleteShopItem(params: {
  itemId: string;
  itemName: string;
  isFirebase: boolean;
  adminUid: string;
  adminEmail?: string | null;
}): Promise<{ syncedToCloud: boolean; notice: string }> {
  const isBuiltIn = SKIN_CATALOG.some((s) => s.id === params.itemId);
  const nextLocal = readLocalShopItems().filter((entry) => entry.id !== params.itemId);

  if (!params.isFirebase) {
    writeLocalShopItems(nextLocal);
    return {
      syncedToCloud: false,
      notice: isBuiltIn
        ? `Локальные изменения для базового скина «${params.itemName}» сброшены.`
        : `Скин «${params.itemName}» удалён локально.`,
    };
  }

  const effectiveUid = auth.currentUser?.uid || params.adminUid;
  const itemRef = doc(db, 'shop_items', params.itemId);
  const audit = createAdminAuditLogPayload({
    action: 'shop_item_update',
    adminUid: effectiveUid,
    adminEmail: params.adminEmail ?? auth.currentUser?.email ?? null,
    details: `${isBuiltIn ? 'Сброшен' : 'Удалён'} скин «${params.itemName}» (${params.itemId})`.slice(0, 240),
    metadata: {
      operation: 'delete',
      itemId: params.itemId,
      wasBuiltIn: isBuiltIn,
    },
  });

  try {
    const batch = writeBatch(db);
    batch.delete(itemRef);
    batch.set(doc(db, 'adminAuditLog', audit.logId), {
      ...audit,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    writeLocalShopItems(nextLocal);
    return {
      syncedToCloud: true,
      notice: isBuiltIn
        ? `Облачная запись для «${params.itemName}» удалена (возвращены стандартные настройки).`
        : `Скин «${params.itemName}» удалён из Firestore.`,
    };
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    if (code === 'permission-denied') {
      throw new Error(
        'Нет прав Firestore для удаления из shop_items. Опубликуйте обновлённые правила firestore.rules в Firebase Console.'
      );
    }
    logFirestoreError(error, OperationType.DELETE, `shop_items/${params.itemId}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось удалить скин из Firestore.'));
  }
}

export async function adminSeedDefaultShopItems(params: {
  isFirebase: boolean;
  adminUid: string;
  adminEmail?: string | null;
}): Promise<{ count: number; notice: string }> {
  const existingLocal = readLocalShopItems();
  const byId = new Map<string, SkinCatalogItem>();
  for (const item of existingLocal) byId.set(item.id, item);

  const toSeed: SkinCatalogItem[] = [];
  SKIN_CATALOG.forEach((base, idx) => {
    if (!byId.has(base.id)) {
      toSeed.push({
        ...base,
        isActive: true,
        sortOrder: (idx + 1) * 10,
        isCustom: false,
        updatedAtMs: Date.now(),
      });
    }
  });

  if (!params.isFirebase) {
    if (toSeed.length > 0) {
      writeLocalShopItems([...existingLocal, ...toSeed]);
    }
    return {
      count: toSeed.length,
      notice:
        toSeed.length > 0
          ? `Добавлено базовых скинов: ${toSeed.length}.`
          : 'Все базовые скины уже присутствуют.',
    };
  }

  const effectiveUid = auth.currentUser?.uid || params.adminUid;
  try {
    const snap = await getDocs(query(collection(db, 'shop_items'), limit(150)));
    const cloudIds = new Set(snap.docs.map((d) => d.id));
    const missingCloud: SkinCatalogItem[] = [];
    SKIN_CATALOG.forEach((base, idx) => {
      if (!cloudIds.has(base.id)) {
        missingCloud.push({
          ...base,
          isActive: true,
          sortOrder: (idx + 1) * 10,
          isCustom: false,
          updatedAtMs: Date.now(),
        });
      }
    });

    if (missingCloud.length === 0) {
      return {
        count: 0,
        notice: 'Все базовые скины уже опубликованы в Firestore.',
      };
    }

    const batch = writeBatch(db);
    for (const item of missingCloud) {
      batch.set(
        doc(db, 'shop_items', item.id),
        buildShopItemFirestorePayload(item, effectiveUid, true)
      );
    }
    const audit = createAdminAuditLogPayload({
      action: 'shop_item_update',
      adminUid: effectiveUid,
      adminEmail: params.adminEmail ?? auth.currentUser?.email ?? null,
      details: `Опубликовано базовых скинов в shop_items: ${missingCloud.length}`.slice(0, 240),
      metadata: {
        operation: 'seed',
        seededCount: missingCloud.length,
      },
    });
    batch.set(doc(db, 'adminAuditLog', audit.logId), {
      ...audit,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      count: missingCloud.length,
      notice: `Опубликовано базовых скинов в Firestore: ${missingCloud.length}.`,
    };
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    if (code === 'permission-denied') {
      throw new Error(
        'Нет прав Firestore для публикации базового каталога в shop_items. Опубликуйте обновлённые правила firestore.rules.'
      );
    }
    logFirestoreError(error, OperationType.WRITE, 'shop_items');
    throw new Error(formatShopFirestoreError(error, 'Не удалось опубликовать базовые скины.'));
  }
}

function readLocalOwnedSkinsMap(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_OWNED_SKINS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalOwnedSkinsMap(map: Record<string, string[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_OWNED_SKINS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

function readLocalEquippedSkinsMap(): Record<string, EquippedSkinsState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_EQUIPPED_SKINS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, EquippedSkinsState>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalEquippedSkinsMap(map: Record<string, EquippedSkinsState>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_EQUIPPED_SKINS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadLocalOwnedSkinIds(uid: string): string[] {
  const map = readLocalOwnedSkinsMap();
  const list = map[uid];
  return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : [];
}

export function loadLocalEquippedSkins(uid: string): EquippedSkinsState {
  const map = readLocalEquippedSkinsMap();
  const raw = map[uid];
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_EQUIPPED_SKINS };
  return {
    board: typeof raw.board === 'string' && raw.board ? raw.board : DEFAULT_EQUIPPED_SKINS.board,
    checkers:
      typeof raw.checkers === 'string' && raw.checkers
        ? raw.checkers
        : DEFAULT_EQUIPPED_SKINS.checkers,
    dice: typeof raw.dice === 'string' && raw.dice ? raw.dice : DEFAULT_EQUIPPED_SKINS.dice,
  };
}

export function saveLocalEquippedSkins(uid: string, next: EquippedSkinsState): void {
  const map = readLocalEquippedSkinsMap();
  writeLocalEquippedSkinsMap({
    ...map,
    [uid]: {
      board: next.board,
      checkers: next.checkers,
      dice: next.dice,
    },
  });
}

function formatShopFirestoreError(error: unknown, fallback: string): string {
  const code = extractFirestoreErrorCode(error);
  if (code === 'permission-denied') {
    return 'Нет прав доступа для операции в магазине. Убедитесь, что актуальные правила firestore.rules опубликованы в Firebase Console для базы (default).';
  }
  if (code === 'unauthenticated') {
    return 'Сессия входа истекла. Перезапустите приложение и попробуйте снова.';
  }
  if (code === 'unavailable' || code === 'deadline-exceeded') {
    return 'Ошибка сети при обращении к магазину. Проверьте интернет и повторите попытку.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export async function fetchOwnedSkinIds(
  transport: LobbyTransportKind,
  uid: string,
  options?: {
    onPermissionDenied?: () => void;
    onSuccess?: () => void;
    catalog?: readonly SkinCatalogItem[];
  }
): Promise<string[]> {
  if (transport !== 'firebase') {
    options?.onSuccess?.();
    return loadLocalOwnedSkinIds(uid);
  }
  const path = `users/${uid}/ownedSkins`;
  try {
    const q = query(collection(db, 'users', uid, 'ownedSkins'), limit(100));
    const snap = await getDocs(q);
    const ids = snap.docs
      .map((d) => {
        const data = d.data() as Partial<OwnedSkinDoc>;
        return typeof data.skinId === 'string' && data.skinId ? data.skinId : d.id;
      })
      .filter((id) => Boolean(id));
    const localMap = readLocalOwnedSkinsMap();
    const deduped = Array.from(new Set(ids));
    writeLocalOwnedSkinsMap({ ...localMap, [uid]: deduped });
    options?.onSuccess?.();
    return deduped;
  } catch (error) {
    if (extractFirestoreErrorCode(error) === 'permission-denied') {
      options?.onPermissionDenied?.();
      console.warn(
        `[skinShop] Skipping cloud ownedSkins sync (${path}): permission-denied. Publish updated firestore.rules for database (default) to enable cloud skins.`
      );
      return loadLocalOwnedSkinIds(uid);
    }
    logFirestoreError(error, OperationType.LIST, path);
    return loadLocalOwnedSkinIds(uid);
  }
}

export interface PurchaseSkinResult {
  wallet: WalletDoc;
  skinId: string;
  priceCoins: number;
  ownedSkinIds: string[];
  tx: WalletTransactionDoc;
}

/**
 * Purchases a board/checker/dice skin strictly with yellow coins (`shopCoinsBalance`).
 * - Rejects `selectedCurrency !== 'coins'` immediately on the client and in Firestore rules.
 * - Never deducts or mutates `wallets/{uid}.balance` or `wallets/{uid}.frozen` (room stakes balance).
 */
export async function purchaseSkin(params: {
  transport: LobbyTransportKind;
  uid: string;
  skinId: string;
  selectedCurrency: ShopCurrency;
  ownedSkinIds: readonly string[];
  catalog?: readonly SkinCatalogItem[];
}): Promise<PurchaseSkinResult> {
  const { transport, uid, skinId, selectedCurrency } = params;
  const activeCatalog = params.catalog ?? loadMergedShopCatalog();
  const item = getSkinCatalogItem(skinId, activeCatalog);
  if (!item) {
    throw new Error('Товар не найден в каталоге магазина.');
  }

  // Hard currency gate BEFORE touching storage or Firestore
  if (selectedCurrency !== 'coins') {
    throw new Error(
      'Оплата скинов зелёными купюрами (credits) запрещена. Покупка тем оформления, шашек и заров доступна только за жёлтые монеты (coins).'
    );
  }

  const nowMs = Date.now();
  const txId = `skin_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const roomCredits = getRoomCreditsBalance(wallet);
    const shopCoins = getShopCoinsBalance(wallet);

    const check = evaluateSkinPurchase({
      skinId,
      selectedCurrency,
      shopCoinsBalance: shopCoins,
      roomCreditsBalance: roomCredits,
      ownedSkinIds: params.ownedSkinIds,
      catalog: activeCatalog,
    });
    if (!check.allowed) {
      throw new Error(check.message ?? 'Невозможно выполнить покупку.');
    }

    const nextShopCoins = shopCoins - item.priceCoins;
    const nextWallet: WalletDoc = {
      ...wallet,
      // STRICT INVARIANT: room/table credits balance and frozen are untouched
      balance: roomCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: nextShopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'skin_purchase',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'skin_purchase',
      currency: 'coins',
      amount: item.priceCoins,
      signedDelta: -item.priceCoins,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: roomCredits, // Room balance unchanged!
      shopCoinsBalanceAfter: nextShopCoins,
      itemId: item.id,
      description: `Покупка скина «${item.name}»: -${formatShopCoins(item.priceCoins)}`.slice(0, 140),
      createdAtMs: nowMs,
    };

    const nextOwned = Array.from(new Set([...loadLocalOwnedSkinIds(uid), ...params.ownedSkinIds, item.id]));
    const ownedMap = readLocalOwnedSkinsMap();
    writeLocalOwnedSkinsMap({ ...ownedMap, [uid]: nextOwned });
    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    return {
      wallet: nextWallet,
      skinId: item.id,
      priceCoins: item.priceCoins,
      ownedSkinIds: nextOwned,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const ownedSkinRef = doc(db, 'users', uid, 'ownedSkins', item.id);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  const WALLET_ALLOWED_KEYS = new Set([
    'uid',
    'balance',
    'frozen',
    'shopCoinsBalance',
    'lastRoomCode',
    'lastRequestId',
    'lastTxId',
    'lastAction',
    'createdAt',
    'updatedAt',
  ]);
  const WALLET_REQUIRED_KEYS = [
    'uid',
    'balance',
    'frozen',
    'lastAction',
    'createdAt',
    'updatedAt',
  ];
  const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
  const VALID_ROOM_CODE_RE = /^[A-Z0-9-]{4,16}$/;

  let diagWalletRaw: Record<string, unknown> | null = null;
  let diagOwnedExists: boolean | null = null;
  let diagTxPayload: Record<string, unknown> | null = null;

  const shopItemRef = doc(db, 'shop_items', item.id);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, ownedSnap, shopItemSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(ownedSkinRef),
        tx.get(shopItemRef),
      ]);
      diagOwnedExists = ownedSnap.exists();
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан. Подождите пару секунд и повторите.');
      }

      // Resolve authoritative item price/category/status from Firestore shop_items when present
      const authoritativeItem = shopItemSnap.exists()
        ? sanitizeShopItemToCatalog({
            ...(shopItemSnap.data() as Record<string, unknown>),
            id: item.id,
          }) ?? item
        : item;

      const rawWallet = walletSnap.data() as Record<string, unknown>;
      diagWalletRaw = rawWallet;
      const walletData = rawWallet as unknown as WalletDoc;
      const roomCredits = getRoomCreditsBalance(walletData);
      const shopCoins = getShopCoinsBalance(walletData);
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));

      const ownedSet = new Set(params.ownedSkinIds);
      if (ownedSnap.exists()) {
        ownedSet.add(authoritativeItem.id);
      }

      const check = evaluateSkinPurchase({
        skinId: authoritativeItem.id,
        selectedCurrency: 'coins',
        shopCoinsBalance: shopCoins,
        roomCreditsBalance: roomCredits,
        ownedSkinIds: ownedSet,
        catalog: [authoritativeItem],
      });
      if (!check.allowed) {
        throw new Error(check.message ?? 'Невозможно выполнить покупку.');
      }

      const nextShopCoins = shopCoins - authoritativeItem.priceCoins;
      const description = `Покупка скина «${authoritativeItem.name}»: -${formatShopCoins(authoritativeItem.priceCoins)}`.slice(0, 140);

      diagTxPayload = {
        txId,
        skinId: authoritativeItem.id,
        category: authoritativeItem.category,
        priceCoins: authoritativeItem.priceCoins,
        roomCredits,
        frozen,
        shopCoinsBefore: shopCoins,
        nextShopCoins,
        descriptionLen: description.length,
        fromCloudShopItem: shopItemSnap.exists(),
      };

      // STRICT INVARIANT: `balance` and `frozen` are NEVER changed on skin purchase!
      tx.update(walletRef, {
        balance: roomCredits,
        frozen,
        shopCoinsBalance: nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'skin_purchase',
        updatedAt: serverTimestamp(),
      });

      tx.set(ownedSkinRef, {
        skinId: authoritativeItem.id,
        uid,
        category: authoritativeItem.category,
        currency: 'coins',
        priceCoins: authoritativeItem.priceCoins,
        txId,
        purchasedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'skin_purchase',
        currency: 'coins',
        amount: authoritativeItem.priceCoins,
        signedDelta: -authoritativeItem.priceCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: roomCredits,
        shopCoinsBalanceAfter: nextShopCoins,
        itemId: authoritativeItem.id,
        description,
        createdAt: serverTimestamp(),
      });

      const nextOwned = Array.from(new Set([...ownedSet, authoritativeItem.id]));
      const nextWallet: WalletDoc = {
        ...walletData,
        balance: roomCredits,
        frozen,
        shopCoinsBalance: nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'skin_purchase',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'skin_purchase',
        currency: 'coins',
        amount: authoritativeItem.priceCoins,
        signedDelta: -authoritativeItem.priceCoins,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: roomCredits,
        shopCoinsBalanceAfter: nextShopCoins,
        itemId: authoritativeItem.id,
        description,
        createdAtMs: nowMs,
      };

      const ownedMap = readLocalOwnedSkinsMap();
      writeLocalOwnedSkinsMap({ ...ownedMap, [uid]: nextOwned });

      return {
        wallet: nextWallet,
        skinId: authoritativeItem.id,
        priceCoins: authoritativeItem.priceCoins,
        ownedSkinIds: nextOwned,
        tx: txDoc,
      };
    });
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    if (!code && error instanceof Error) {
      throw error;
    }

    if (code === 'permission-denied') {
      const issues: string[] = [];
      let walletKeys: string[] = [];
      let unknownKeys: string[] = [];
      let missingKeys: string[] = [];
      let userIsBanned: unknown = null;

      if (diagOwnedExists === true) {
        issues.push(`ownedSkins/${item.id} уже существует`);
      }
      if (diagWalletRaw) {
        const raw = diagWalletRaw as Record<string, unknown>;
        walletKeys = Object.keys(raw);
        unknownKeys = walletKeys.filter((k) => !WALLET_ALLOWED_KEYS.has(k));
        missingKeys = WALLET_REQUIRED_KEYS.filter((k) => !(k in raw));
        if (unknownKeys.length > 0) {
          issues.push(`лишние поля в wallets/${uid}: ${unknownKeys.join(', ')}`);
        }
        if (missingKeys.length > 0) {
          issues.push(`нет полей в wallets/${uid}: ${missingKeys.join(', ')}`);
        }
        if (raw.uid !== uid) {
          issues.push(`wallet.uid (${String(raw.uid)}) != ${uid}`);
        }
        if (typeof raw.balance !== 'number' || !Number.isInteger(raw.balance) || raw.balance < 0) {
          issues.push(`wallet.balance не int>=0 (${String(raw.balance)})`);
        }
        if (typeof raw.frozen !== 'number' || !Number.isInteger(raw.frozen) || raw.frozen < 0) {
          issues.push(`wallet.frozen не int>=0 (${String(raw.frozen)})`);
        }
        if (
          'shopCoinsBalance' in raw &&
          (typeof raw.shopCoinsBalance !== 'number' ||
            !Number.isInteger(raw.shopCoinsBalance) ||
            raw.shopCoinsBalance < 0)
        ) {
          issues.push(`wallet.shopCoinsBalance не int>=0 (${String(raw.shopCoinsBalance)})`);
        }
        if (
          'lastRoomCode' in raw &&
          raw.lastRoomCode !== null &&
          (typeof raw.lastRoomCode !== 'string' || !VALID_ROOM_CODE_RE.test(raw.lastRoomCode))
        ) {
          issues.push(`wallet.lastRoomCode invalid (${String(raw.lastRoomCode)})`);
        }
        if (
          'lastRequestId' in raw &&
          raw.lastRequestId !== null &&
          (typeof raw.lastRequestId !== 'string' || !VALID_ID_RE.test(raw.lastRequestId))
        ) {
          issues.push(`wallet.lastRequestId invalid (${String(raw.lastRequestId)})`);
        }
        if (
          'lastTxId' in raw &&
          raw.lastTxId !== null &&
          (typeof raw.lastTxId !== 'string' || !VALID_ID_RE.test(raw.lastTxId))
        ) {
          issues.push(`wallet.lastTxId invalid (${String(raw.lastTxId)})`);
        }
      }

      let walletWireTypes: Record<string, string> | null = null;
      let ownedSkinsInCloud: Array<Record<string, unknown>> | null = null;
      let recentTxsInCloud: Array<Record<string, unknown>> | null = null;
      let walletSnapshotMeta: Record<string, unknown> | null = null;
      if (diagWalletRaw) {
        const raw = diagWalletRaw as Record<string, unknown>;
        walletSnapshotMeta = {
          lastAction: raw.lastAction ?? null,
          lastRoomCode: raw.lastRoomCode ?? null,
          lastRequestId: raw.lastRequestId ?? null,
          lastTxId: raw.lastTxId ?? null,
          createdAtType:
            raw.createdAt && typeof raw.createdAt === 'object' && 'seconds' in (raw.createdAt as object)
              ? 'timestamp'
              : typeof raw.createdAt,
          updatedAtType:
            raw.updatedAt && typeof raw.updatedAt === 'object' && 'seconds' in (raw.updatedAt as object)
              ? 'timestamp'
              : typeof raw.updatedAt,
        };
      }

      try {
        const idToken = await auth.currentUser?.getIdToken();
        if (idToken) {
          const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents`;
          const headers = { Authorization: `Bearer ${idToken}` };
          const [walletResp, ownedResp, txsResp] = await Promise.all([
            fetch(`${base}/wallets/${encodeURIComponent(uid)}`, { headers }),
            fetch(`${base}/users/${encodeURIComponent(uid)}/ownedSkins?pageSize=20`, { headers }),
            fetch(`${base}/wallets/${encodeURIComponent(uid)}/transactions?pageSize=10`, { headers }),
          ]);
          if (walletResp.ok) {
            const json = (await walletResp.json()) as { fields?: Record<string, Record<string, unknown>> };
            if (json.fields && typeof json.fields === 'object') {
              walletWireTypes = {};
              for (const [k, v] of Object.entries(json.fields)) {
                const valueType = Object.keys(v)[0] ?? 'unknown';
                walletWireTypes[k] = valueType;
                if (
                  (k === 'shopCoinsBalance' || k === 'balance' || k === 'frozen') &&
                  valueType !== 'integerValue'
                ) {
                  issues.push(`wallets/${uid}.${k} имеет тип ${valueType} вместо integerValue`);
                }
                if (
                  (k === 'createdAt' || k === 'updatedAt') &&
                  valueType !== 'timestampValue'
                ) {
                  issues.push(`wallets/${uid}.${k} имеет тип ${valueType} вместо timestampValue`);
                }
              }
            }
          }
          if (ownedResp.ok) {
            const json = (await ownedResp.json()) as {
              documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
            };
            ownedSkinsInCloud = (json.documents ?? []).map((d) => {
              const id = d.name?.split('/').pop() ?? '';
              const f = d.fields ?? {};
              return {
                id,
                category: f.category?.stringValue ?? null,
                priceCoins: f.priceCoins?.integerValue ?? f.priceCoins?.doubleValue ?? null,
                currency: f.currency?.stringValue ?? null,
              };
            });
          }
          if (txsResp.ok) {
            const json = (await txsResp.json()) as {
              documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
            };
            recentTxsInCloud = (json.documents ?? []).map((d) => {
              const id = d.name?.split('/').pop() ?? '';
              const f = d.fields ?? {};
              return {
                id,
                type: f.type?.stringValue ?? null,
                itemId: f.itemId?.stringValue ?? null,
                currency: f.currency?.stringValue ?? null,
                amount: f.amount?.integerValue ?? f.amount?.doubleValue ?? null,
              };
            });
          }
        }
      } catch {
        // ignore secondary REST diagnostic failure
      }

      try {
        const userSnap = await getDoc(doc(db, 'users', uid));
        if (userSnap.exists()) {
          userIsBanned = userSnap.data()?.isBanned ?? false;
          if (userIsBanned === true) {
            issues.push(`users/${uid}.isBanned == true`);
          }
        }
      } catch {
        // ignore secondary diagnostic read failure
      }

      const diag = {
        uid,
        skinId: item.id,
        code,
        walletKeys,
        unknownKeys,
        missingKeys,
        walletWireTypes,
        walletSnapshotMeta,
        ownedSkinsInCloud,
        recentTxsInCloud,
        diagOwnedExists,
        userIsBanned,
        diagTxPayload,
        issues,
      };
      logFirestoreError(
        error,
        OperationType.WRITE,
        `wallets/${uid}+users/${uid}/ownedSkins/${item.id}`,
        diag
      );
      if (issues.length > 0) {
        throw new Error(
          `Отказано Firestore при покупке скина: ${issues.join('; ')}.`
        );
      }
      throw new Error(
        `Нет прав Firestore для покупки «${item.name}» (${item.id}). Все поля и типы кошелька валидны — замените файл правил целиком (от rules_version = '2'; до последней }) в Firebase Console (inardi-df7fc → (default) → Rules), включая skinPriceCoins/skinCategory, и нажмите Publish.`
      );
    }

    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}/ownedSkins/${item.id}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось завершить покупку скина.'));
  }
}

export interface ExchangeCreditsToCoinsResult {
  wallet: WalletDoc;
  creditsSpent: number;
  coinsReceived: number;
  tx: WalletTransactionDoc;
}

/**
 * Explicit user-initiated atomic exchange: green credits (`balance`) -> yellow coins (`shopCoinsBalance`).
 * This is NEVER invoked implicitly during a skin purchase.
 */
export async function exchangeCreditsToCoins(params: {
  transport: LobbyTransportKind;
  uid: string;
  amount: number;
}): Promise<ExchangeCreditsToCoinsResult> {
  const { transport, uid, amount } = params;
  const nowMs = Date.now();
  const txId = `exch_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;

  if (transport !== 'firebase') {
    const wallets = readLocalWalletMap();
    const wallet = wallets[uid] ?? createInitialWalletDoc(uid, nowMs);
    const plan = planCreditsToCoinsExchange({
      rawAmount: amount,
      currentRoomCredits: getRoomCreditsBalance(wallet),
      currentShopCoins: getShopCoinsBalance(wallet),
    });
    if (!plan.valid) {
      throw new Error(plan.error ?? 'Некорректная сумма обмена.');
    }

    const nextWallet: WalletDoc = {
      ...wallet,
      balance: plan.nextRoomCredits,
      frozen: wallet.frozen,
      shopCoinsBalance: plan.nextShopCoins,
      lastRoomCode: null,
      lastTxId: txId,
      lastAction: 'exchange_to_coins',
      updatedAtMs: nowMs,
    };

    const txDoc: WalletTransactionDoc = {
      txId,
      uid,
      type: 'currency_exchange',
      currency: 'credits',
      amount: plan.creditsToSpend,
      signedDelta: -plan.creditsToSpend,
      roomCode: null,
      stake: 0,
      pot: 0,
      rakeAmount: 0,
      balanceAfter: plan.nextRoomCredits,
      shopCoinsBalanceAfter: plan.nextShopCoins,
      itemId: null,
      description: `Обмен ${formatCredits(plan.creditsToSpend)} → ${formatShopCoins(plan.coinsToReceive)}`.slice(0, 140),
      createdAtMs: nowMs,
    };

    writeLocalWalletMap({ ...wallets, [uid]: nextWallet });
    const txMap = readLocalTxMap();
    writeLocalTxMap({
      ...txMap,
      [uid]: [txDoc, ...(txMap[uid] ?? [])].slice(0, 100),
    });

    return {
      wallet: nextWallet,
      creditsSpent: plan.creditsToSpend,
      coinsReceived: plan.coinsToReceive,
      tx: txDoc,
    };
  }

  const walletRef = doc(db, 'wallets', uid);
  const userRef = doc(db, 'users', uid);
  const txRef = doc(db, 'wallets', uid, 'transactions', txId);

  try {
    return await runTransaction(db, async (tx) => {
      const [walletSnap, userSnap] = await Promise.all([
        tx.get(walletRef),
        tx.get(userRef),
      ]);
      if (!walletSnap.exists()) {
        throw new Error('Кошелёк игрока ещё не создан.');
      }
      if (!userSnap.exists()) {
        throw new Error('Профиль игрока не найден.');
      }

      const walletData = walletSnap.data() as WalletDoc;
      const frozen = Math.max(0, Math.floor(Number(walletData.frozen) || 0));
      const plan = planCreditsToCoinsExchange({
        rawAmount: amount,
        currentRoomCredits: getRoomCreditsBalance(walletData),
        currentShopCoins: getShopCoinsBalance(walletData),
      });
      if (!plan.valid) {
        throw new Error(plan.error ?? 'Некорректная сумма обмена.');
      }

      const description = `Обмен ${formatCredits(plan.creditsToSpend)} → ${formatShopCoins(plan.coinsToReceive)}`.slice(0, 140);

      tx.update(walletRef, {
        balance: plan.nextRoomCredits,
        frozen,
        shopCoinsBalance: plan.nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'exchange_to_coins',
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        coinsBalance: plan.nextRoomCredits,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        txId,
        uid,
        type: 'currency_exchange',
        currency: 'credits',
        amount: plan.creditsToSpend,
        signedDelta: -plan.creditsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: null,
        description,
        createdAt: serverTimestamp(),
      });

      const nextWallet: WalletDoc = {
        ...walletData,
        balance: plan.nextRoomCredits,
        frozen,
        shopCoinsBalance: plan.nextShopCoins,
        lastRoomCode: null,
        lastTxId: txId,
        lastAction: 'exchange_to_coins',
        updatedAtMs: nowMs,
      };
      const txDoc: WalletTransactionDoc = {
        txId,
        uid,
        type: 'currency_exchange',
        currency: 'credits',
        amount: plan.creditsToSpend,
        signedDelta: -plan.creditsToSpend,
        roomCode: null,
        stake: 0,
        pot: 0,
        rakeAmount: 0,
        balanceAfter: plan.nextRoomCredits,
        shopCoinsBalanceAfter: plan.nextShopCoins,
        itemId: null,
        description,
        createdAtMs: nowMs,
      };

      return {
        wallet: nextWallet,
        creditsSpent: plan.creditsToSpend,
        coinsReceived: plan.coinsToReceive,
        tx: txDoc,
      };
    });
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `wallets/${uid}+users/${uid}`);
    throw new Error(formatShopFirestoreError(error, 'Не удалось обменять купюры на монеты.'));
  }
}

export interface EquipSkinResult {
  equipped: EquippedSkinsState;
  syncedToCloud: boolean;
  cloudWarning: string | null;
}

export async function equipSkin(params: {
  transport: LobbyTransportKind;
  uid: string;
  category: SkinCategory;
  skinId: string;
  currentEquipped: EquippedSkinsState;
  ownedSkinIds: readonly string[];
  catalog?: readonly SkinCatalogItem[];
}): Promise<EquipSkinResult> {
  const activeCatalog = params.catalog ?? loadMergedShopCatalog();
  const item = getSkinCatalogItem(params.skinId, activeCatalog);
  if (!item || item.category !== params.category) {
    throw new Error('Выбранный скин не найден в этой категории.');
  }
  const ownedSet = new Set(params.ownedSkinIds);
  if (!item.isDefault && item.priceCoins > 0 && !ownedSet.has(item.id)) {
    throw new Error('Сначала купите этот скин за жёлтые монеты (coins).');
  }

  const next: EquippedSkinsState = {
    ...params.currentEquipped,
    [params.category]: item.id,
  };
  saveLocalEquippedSkins(params.uid, next);

  if (params.transport !== 'firebase') {
    return { equipped: next, syncedToCloud: false, cloudWarning: null };
  }

  const fieldName =
    params.category === 'board'
      ? 'equippedBoardSkinId'
      : params.category === 'checkers'
      ? 'equippedCheckerSkinId'
      : 'equippedDiceSkinId';
  try {
    await updateDoc(doc(db, 'users', params.uid), {
      [fieldName]: item.id,
      updatedAt: serverTimestamp(),
    });
    return { equipped: next, syncedToCloud: true, cloudWarning: null };
  } catch (error) {
    const code = extractFirestoreErrorCode(error);
    // Non-fatal: equipped choice stays applied locally even if remote rules haven't been published yet.
    if (code === 'permission-denied') {
      console.warn(
        `[skinShop] Equipped skin saved locally; cloud sync on users/${params.uid}.${fieldName} failed (permission-denied). Publish updated firestore.rules.`
      );
      return {
        equipped: next,
        syncedToCloud: false,
        cloudWarning:
          'Применён локально (в облако не записался — нет прав users/{uid}, проверьте правила firestore.rules).',
      };
    }
    logFirestoreError(error, OperationType.UPDATE, `users/${params.uid}`);
    return {
      equipped: next,
      syncedToCloud: false,
      cloudWarning:
        'Применён локально, но синхронизация с облаком временно не удалась.',
    };
  }
}
