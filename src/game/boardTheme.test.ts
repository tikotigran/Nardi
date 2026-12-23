import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BOARD_THEME_PRESETS,
  DEFAULT_BOARD_THEME,
  DEFAULT_MOBILE_BOARD_THEME,
  adjustHexColor,
  areBoardThemeProfilesEqual,
  areBoardThemesEqual,
  buildThemePreviewBoardState,
  computeMobilePreviewAspectRatio,
  deriveAppThemeCssVars,
  deriveBoardSurfaceCssVars,
  detectBoardThemeDevice,
  extractBoardThemeProfiles,
  getDefaultBoardThemeForDevice,
  resolveBoardThemeForDevice,
  sanitizeBoardThemeConfig,
  serializeBoardThemeForFirestore,
  serializeBoardThemeProfilesForFirestore,
} from './boardTheme';
import {
  computeCheckerStackLayout,
  computePointCheckerGeometry,
} from './stackLayout';

test('sanitizeBoardThemeConfig clamps all dimension sliders, styles, and colors cleanly', () => {
  const sanitized = sanitizeBoardThemeConfig({
    checkerStepPercent: 120,
    maxStackHeightPercent: 10,
    checkerSizePercent: 200,
    firstCheckerOffsetPx: -5,
    checkerReliefDepth: 500,
    triangleHeightPercent: 40,
    triangleCornerRadiusPx: 99,
    showRailGroove: false,
    railGrooveHeightPx: -10,
    frameWidthPx: 1,
    barWidthPx: 100,
    boardBorderRadiusPx: -3,
    boardMaxHeightPercent: 180,
    showPointNumbers: true,
    frameColor: 'not-a-color',
    oddPointColor: '#ABCDEF',
    appBgColor: '#102030',
    panelBgColor: 'bad',
    accentColor: '#AABBCC',
    checkerStyle: 'premium',
    diceStyle: 'dark_gold',
  });

  assert.equal(sanitized.checkerStepPercent, 95);
  assert.equal(sanitized.maxStackHeightPercent, 60);
  assert.equal(sanitized.checkerSizePercent, 105);
  assert.equal(sanitized.firstCheckerOffsetPx, 0);
  assert.equal(sanitized.checkerReliefDepth, 100);
  assert.equal(sanitized.triangleHeightPercent, 65);
  assert.equal(sanitized.triangleCornerRadiusPx, 30);
  assert.equal(sanitized.showRailGroove, false);
  assert.equal(sanitized.railGrooveHeightPx, 0);
  assert.equal(sanitized.frameWidthPx, 4);
  assert.equal(sanitized.barWidthPx, 64);
  assert.equal(sanitized.boardBorderRadiusPx, 0);
  assert.equal(sanitized.boardMaxHeightPercent, 100);
  assert.equal(sanitized.showPointNumbers, true);
  assert.equal(sanitized.frameColor, DEFAULT_BOARD_THEME.frameColor);
  assert.equal(sanitized.oddPointColor, '#abcdef');
  assert.equal(sanitized.appBgColor, '#102030');
  assert.equal(sanitized.panelBgColor, DEFAULT_BOARD_THEME.panelBgColor);
  assert.equal(sanitized.accentColor, '#aabbcc');
  assert.equal(sanitized.checkerStyle, 'premium');
  assert.equal(sanitized.diceStyle, 'dark_gold');

  const minBar = sanitizeBoardThemeConfig({ barWidthPx: 2, boardMaxHeightPercent: 10 });
  assert.equal(minBar.barWidthPx, 5);
  assert.equal(minBar.boardMaxHeightPercent, 35);
  assert.equal(sanitizeBoardThemeConfig({ barWidthPx: 5 }).barWidthPx, 5);
  assert.equal(sanitizeBoardThemeConfig({}).boardMaxHeightPercent, 55);
});

test('BOARD_THEME_PRESETS includes all 3 named presets with valid sanitized configs', () => {
  assert.equal(BOARD_THEME_PRESETS.length, 3);
  const labels = BOARD_THEME_PRESETS.map((p) => p.label);
  assert.deepEqual(labels, [
    'Классическое дерево',
    'Тёмный орех',
    'Королевский изумруд',
  ]);
  for (const preset of BOARD_THEME_PRESETS) {
    const resanitized = sanitizeBoardThemeConfig(preset.theme);
    assert.deepEqual(resanitized, preset.theme);
  }
});

test('15-checker stack automatically compresses to respect themed maxStackHeightPercent without overflowing center', () => {
  const geo = computePointCheckerGeometry(57, 260, {
    checkerSizePercent: 85,
    firstCheckerOffsetPx: 4,
    maxStackHeightPercent: 80,
  });
  // 260 * 0.80 - 4 = 204
  assert.equal(geo.maxStackHeight, 204);

  const stack15 = computeCheckerStackLayout({
    count: 15,
    checkerDiameter: geo.checkerDiameter,
    maxStackHeight: geo.maxStackHeight,
    stepPercent: 60,
  });

  assert.equal(stack15.offsets.length, 15);
  assert.ok(stack15.totalHeight <= geo.maxStackHeight + 0.05);

  const stack5 = computeCheckerStackLayout({
    count: 5,
    checkerDiameter: geo.checkerDiameter,
    maxStackHeight: geo.maxStackHeight,
    stepPercent: 60,
  });
  assert.equal(stack5.stepY, Math.round(geo.checkerDiameter * 0.6 * 100) / 100);
});

test('buildThemePreviewBoardState includes a 15-checker point plus 2-5 checker stacks for live preview', () => {
  const state = buildThemePreviewBoardState();
  const counts = state.points.map((p) => p.count);
  assert.ok(counts.includes(15));
  assert.ok(counts.includes(5));
  assert.ok(counts.includes(4));
  assert.ok(counts.includes(3));
  assert.ok(counts.includes(2));
});

test('serializeBoardThemeForFirestore strips unknown keys and sets updatedBy and updatedByUid', () => {
  const payload = serializeBoardThemeForFirestore(
    {
      ...DEFAULT_BOARD_THEME,
      frameColor: '#123456',
      barWidthPx: 5,
      boardMaxHeightPercent: 72,
      appBgColor: '#0c1218',
      checkerStyle: 'smooth',
      diceStyle: 'tactile_3d',
    },
    'admin_uid_1'
  );
  assert.equal(payload.updatedBy, 'admin_uid_1');
  assert.equal(payload.updatedByUid, 'admin_uid_1');
  assert.equal(payload.frameColor, '#123456');
  assert.equal(payload.barWidthPx, 5);
  assert.equal(payload.boardMaxHeightPercent, 72);
  assert.equal(payload.appBgColor, '#0c1218');
  assert.equal(payload.checkerStyle, 'smooth');
  assert.equal(payload.diceStyle, 'tactile_3d');
  assert.equal('updatedAtMs' in payload, false);

  const hydrated = sanitizeBoardThemeConfig({
    ...payload,
    updatedAt: { toMillis: () => 1733050000000 },
  });
  assert.equal(hydrated.updatedBy, 'admin_uid_1');
  assert.equal(hydrated.updatedAtMs, 1733050000000);
  assert.equal(
    areBoardThemesEqual(hydrated, {
      ...DEFAULT_BOARD_THEME,
      frameColor: '#123456',
      barWidthPx: 5,
      boardMaxHeightPercent: 72,
      appBgColor: '#0c1218',
      checkerStyle: 'smooth',
      diceStyle: 'tactile_3d',
    }),
    true
  );
});

test('adjustHexColor, deriveAppThemeCssVars, and deriveBoardSurfaceCssVars produce valid CSS variables', () => {
  assert.equal(adjustHexColor('#102030', 16), '#203040');
  assert.equal(adjustHexColor('#050505', -20), '#000000');
  const appVars = deriveAppThemeCssVars(DEFAULT_BOARD_THEME);
  assert.equal(appVars['--app-bg-color'], DEFAULT_BOARD_THEME.appBgColor);
  assert.equal(appVars['--app-panel-bg'], DEFAULT_BOARD_THEME.panelBgColor);
  assert.equal(appVars['--app-accent'], DEFAULT_BOARD_THEME.accentColor);
  const vars = deriveBoardSurfaceCssVars(DEFAULT_BOARD_THEME);
  assert.ok(vars['--board-frame-bg'].includes(DEFAULT_BOARD_THEME.frameColor));
  assert.ok(vars['--board-field-bg'].includes(DEFAULT_BOARD_THEME.fieldColor));
});

test('sanitizeBoardThemeConfig validates checkerAnimationDurationMs and diceSoundUrl safely', () => {
  assert.equal(sanitizeBoardThemeConfig({}).checkerAnimationDurationMs, 280);
  assert.equal(sanitizeBoardThemeConfig({}).diceSoundUrl, '');

  assert.equal(
    sanitizeBoardThemeConfig({ checkerAnimationDurationMs: 25 }).checkerAnimationDurationMs,
    100
  );
  assert.equal(
    sanitizeBoardThemeConfig({ checkerAnimationDurationMs: 2500 }).checkerAnimationDurationMs,
    1000
  );
  assert.equal(
    sanitizeBoardThemeConfig({ checkerAnimationDurationMs: 420 }).checkerAnimationDurationMs,
    420
  );

  const httpsUrl = 'https://cdn.example.com/sounds/dice-roll.mp3';
  const dataUrl = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA';
  assert.equal(sanitizeBoardThemeConfig({ diceSoundUrl: httpsUrl }).diceSoundUrl, httpsUrl);
  assert.equal(sanitizeBoardThemeConfig({ diceSoundUrl: dataUrl }).diceSoundUrl, dataUrl);

  // Reject insecure or non-audio URLs
  assert.equal(sanitizeBoardThemeConfig({ diceSoundUrl: 'http://insecure.example.com/dice.mp3' }).diceSoundUrl, '');
  assert.equal(sanitizeBoardThemeConfig({ diceSoundUrl: 'javascript:alert(1)' }).diceSoundUrl, '');
  assert.equal(sanitizeBoardThemeConfig({ diceSoundUrl: 'data:text/html;base64,PGh0bWw+' }).diceSoundUrl, '');

  const serialized = serializeBoardThemeForFirestore(
    {
      ...DEFAULT_BOARD_THEME,
      checkerAnimationDurationMs: 550,
      diceSoundUrl: httpsUrl,
    },
    'admin_1'
  );
  assert.equal(serialized.checkerAnimationDurationMs, 550);
  assert.equal(serialized.diceSoundUrl, httpsUrl);
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, checkerAnimationDurationMs: 550, diceSoundUrl: httpsUrl },
      { ...DEFAULT_BOARD_THEME, checkerAnimationDurationMs: 550, diceSoundUrl: httpsUrl }
    ),
    true
  );
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, checkerAnimationDurationMs: 280 },
      { ...DEFAULT_BOARD_THEME, checkerAnimationDurationMs: 550 }
    ),
    false
  );
});

test('sanitizeBoardThemeConfig validates diceAnimationType and diceAnimationDurationMs cleanly', () => {
  assert.equal(sanitizeBoardThemeConfig({}).diceAnimationType, 'bounce');
  assert.equal(sanitizeBoardThemeConfig({}).diceAnimationDurationMs, 750);

  assert.equal(sanitizeBoardThemeConfig({ diceAnimationType: 'spin' }).diceAnimationType, 'spin');
  assert.equal(sanitizeBoardThemeConfig({ diceAnimationType: 'bounce' }).diceAnimationType, 'bounce');
  assert.equal(sanitizeBoardThemeConfig({ diceAnimationType: 'shake' }).diceAnimationType, 'shake');
  assert.equal(
    sanitizeBoardThemeConfig({ diceAnimationType: 'invalid_mode' as unknown as 'spin' }).diceAnimationType,
    'bounce'
  );

  assert.equal(sanitizeBoardThemeConfig({ diceAnimationDurationMs: 120 }).diceAnimationDurationMs, 400);
  assert.equal(sanitizeBoardThemeConfig({ diceAnimationDurationMs: 9000 }).diceAnimationDurationMs, 2500);
  assert.equal(sanitizeBoardThemeConfig({ diceAnimationDurationMs: 1350 }).diceAnimationDurationMs, 1350);

  const serialized = serializeBoardThemeForFirestore(
    {
      ...DEFAULT_BOARD_THEME,
      diceAnimationType: 'shake',
      diceAnimationDurationMs: 1450,
    },
    'admin_dice_1'
  );
  assert.equal(serialized.diceAnimationType, 'shake');
  assert.equal(serialized.diceAnimationDurationMs, 1450);

  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'spin', diceAnimationDurationMs: 900 },
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'spin', diceAnimationDurationMs: 900 }
    ),
    true
  );
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'spin', diceAnimationDurationMs: 900 },
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'shake', diceAnimationDurationMs: 900 }
    ),
    false
  );
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'spin', diceAnimationDurationMs: 900 },
      { ...DEFAULT_BOARD_THEME, diceAnimationType: 'spin', diceAnimationDurationMs: 1200 }
    ),
    false
  );
});

test('sanitizeBoardThemeConfig validates checkerSoundUrl safely and serializes it for Firestore', () => {
  assert.equal(sanitizeBoardThemeConfig({}).checkerSoundUrl, '');

  const httpsUrl = 'https://cdn.example.com/sounds/checker-clack.mp3';
  const dataUrl = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAACJWAAACABAAZGF0YQAAAAA=';
  assert.equal(sanitizeBoardThemeConfig({ checkerSoundUrl: httpsUrl }).checkerSoundUrl, httpsUrl);
  assert.equal(sanitizeBoardThemeConfig({ checkerSoundUrl: dataUrl }).checkerSoundUrl, dataUrl);

  // Reject insecure, non-audio, or oversized data URLs
  assert.equal(
    sanitizeBoardThemeConfig({ checkerSoundUrl: 'http://insecure.example.com/clack.mp3' }).checkerSoundUrl,
    ''
  );
  assert.equal(
    sanitizeBoardThemeConfig({ checkerSoundUrl: 'javascript:alert(1)' }).checkerSoundUrl,
    ''
  );
  assert.equal(
    sanitizeBoardThemeConfig({ checkerSoundUrl: 'data:text/plain;base64,SGVsbG8=' }).checkerSoundUrl,
    ''
  );

  const serialized = serializeBoardThemeForFirestore(
    {
      ...DEFAULT_BOARD_THEME,
      checkerSoundUrl: httpsUrl,
    },
    'admin_checker_1'
  );
  assert.equal(serialized.checkerSoundUrl, httpsUrl);

  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, checkerSoundUrl: httpsUrl },
      { ...DEFAULT_BOARD_THEME, checkerSoundUrl: httpsUrl }
    ),
    true
  );
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, checkerSoundUrl: '' },
      { ...DEFAULT_BOARD_THEME, checkerSoundUrl: httpsUrl }
    ),
    false
  );
});

test('sanitizeBoardThemeConfig validates diceSizePercent (60..160) and serializes it for Firestore', () => {
  assert.equal(sanitizeBoardThemeConfig({}).diceSizePercent, 100);
  assert.equal(sanitizeBoardThemeConfig({ diceSizePercent: 25 }).diceSizePercent, 60);
  assert.equal(sanitizeBoardThemeConfig({ diceSizePercent: 220 }).diceSizePercent, 160);
  assert.equal(sanitizeBoardThemeConfig({ diceSizePercent: 135 }).diceSizePercent, 135);

  const serialized = serializeBoardThemeForFirestore(
    {
      ...DEFAULT_BOARD_THEME,
      diceSizePercent: 145,
    },
    'admin_dice_size_1'
  );
  assert.equal(serialized.diceSizePercent, 145);

  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, diceSizePercent: 145 },
      { ...DEFAULT_BOARD_THEME, diceSizePercent: 145 }
    ),
    true
  );
  assert.equal(
    areBoardThemesEqual(
      { ...DEFAULT_BOARD_THEME, diceSizePercent: 100 },
      { ...DEFAULT_BOARD_THEME, diceSizePercent: 145 }
    ),
    false
  );
});

test('desktop and mobile board theme profiles serialize independently without duplicating audio blobs', () => {
  // Legacy flat document without sub-profiles safely populates both desktop and mobile
  const legacy = extractBoardThemeProfiles({
    ...DEFAULT_BOARD_THEME,
    barWidthPx: 38,
    diceSoundUrl: 'https://example.com/dice.mp3',
  });
  assert.equal(legacy.desktop.barWidthPx, 38);
  assert.equal(legacy.mobile.barWidthPx, 38);
  assert.equal(legacy.mobile.diceSoundUrl, 'https://example.com/dice.mp3');

  // Independent profiles preserve distinct geometry and shared top-level audio
  const profiles = {
    desktop: {
      ...DEFAULT_BOARD_THEME,
      barWidthPx: 40,
      checkerStepPercent: 60,
      maxStackHeightPercent: 88,
      diceSoundUrl: 'https://example.com/shared-dice.mp3',
      checkerSoundUrl: 'https://example.com/shared-click.mp3',
    },
    mobile: {
      ...DEFAULT_MOBILE_BOARD_THEME,
      barWidthPx: 14,
      checkerStepPercent: 52,
      maxStackHeightPercent: 78,
      diceSoundUrl: 'https://example.com/shared-dice.mp3',
      checkerSoundUrl: 'https://example.com/shared-click.mp3',
    },
  };

  const payload = serializeBoardThemeProfilesForFirestore(profiles, 'admin_uid_1');
  assert.equal(payload.barWidthPx, 40);
  assert.equal(payload.diceSoundUrl, 'https://example.com/shared-dice.mp3');
  assert.equal(payload.desktop.barWidthPx, 40);
  assert.equal(payload.mobile.barWidthPx, 14);
  assert.equal(payload.mobile.checkerStepPercent, 52);
  assert.equal(payload.mobile.maxStackHeightPercent, 78);
  assert.equal('diceSoundUrl' in payload.desktop, false);
  assert.equal('checkerSoundUrl' in payload.mobile, false);

  const hydrated = extractBoardThemeProfiles(payload);
  assert.equal(areBoardThemeProfilesEqual(hydrated, profiles), true);
  assert.equal(
    areBoardThemeProfilesEqual(hydrated, {
      ...profiles,
      mobile: { ...profiles.mobile, barWidthPx: 20 },
    }),
    false
  );

  // Device defaults, detection, and resolution
  assert.equal(getDefaultBoardThemeForDevice('desktop').barWidthPx, 40);
  assert.equal(getDefaultBoardThemeForDevice('mobile').barWidthPx, 22);
  assert.equal(detectBoardThemeDevice(1440, false), 'desktop');
  assert.equal(detectBoardThemeDevice(390, false), 'mobile');
  assert.equal(detectBoardThemeDevice(1280, true), 'mobile');
  assert.equal(resolveBoardThemeForDevice(hydrated, 'desktop').barWidthPx, 40);
  assert.equal(resolveBoardThemeForDevice(hydrated, 'mobile').barWidthPx, 14);

  // Firestore rules and editor UI contracts
  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');
  assert.ok(rulesSrc.includes('function isValidBoardThemeProfileMap'));
  assert.ok(rulesSrc.includes("(!('desktop' in data) || isValidBoardThemeProfileMap(data.desktop))"));
  assert.ok(rulesSrc.includes("(!('mobile' in data) || isValidBoardThemeProfileMap(data.mobile))"));

  const customizerSrc = fs.readFileSync('src/components/BoardDesignCustomizer.tsx', 'utf8');
  assert.ok(customizerSrc.includes('design-device-toggle'));
  assert.ok(customizerSrc.includes('design-device-desktop'));
  assert.ok(customizerSrc.includes('design-device-mobile'));
  assert.ok(customizerSrc.includes('data-preview-device={activeDevice}'));
  assert.ok(customizerSrc.includes('skinAssets={skinAssets}'));
  assert.ok(customizerSrc.includes('layoutMode={activeDevice}'));
  assert.ok(customizerSrc.includes('preferThemeBarWidth'));
  assert.ok(customizerSrc.includes('mergeWithLatest: true'));

  const boardSrc = fs.readFileSync('src/components/BackgammonBoard.tsx', 'utf8');
  assert.ok(boardSrc.includes("layoutMode?: 'auto' | 'desktop' | 'mobile'"));
  assert.ok(boardSrc.includes('data-layout-mode={layoutMode}'));
  assert.ok(boardSrc.includes("layoutMode === 'mobile'"));

  const adminSrc = fs.readFileSync('src/components/AdminDashboard.tsx', 'utf8');
  assert.ok(adminSrc.includes('skinAssets={skinAssets}'));

  const settingsSrc = fs.readFileSync('src/components/AdminGameSettingsPanel.tsx', 'utf8');
  assert.ok(settingsSrc.includes('skinAssets={skinAssets}'));

  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  assert.ok(appSrc.includes('skinAssets={activeSkinAssets}'));
});

test('firestore.rules keeps config/boardTheme validation compact and under the 1,000-expression limit', () => {
  const rulesSrc = fs.readFileSync('firestore.rules', 'utf8');
  assert.equal(rulesSrc.includes('function isValidBoardThemeFields'), false);
  assert.ok(rulesSrc.includes('function isValidBoardThemeProfileMap'));
  assert.ok(rulesSrc.includes('function isValidBoardThemeConfig'));
  assert.ok(rulesSrc.includes("(!('desktop' in data) || isValidBoardThemeProfileMap(data.desktop))"));
  assert.ok(rulesSrc.includes("(!('mobile' in data) || isValidBoardThemeProfileMap(data.mobile))"));
  assert.ok(rulesSrc.includes("('desktop' in data && 'mobile' in data) || isValidBoardThemeProfileMap(data)"));
});

test('computeMobilePreviewAspectRatio matches compact phone proportions and scales smoothly with slider', () => {
  const parse = (css: string) => Number(css.split('/')[0].trim());
  const atMin = parse(computeMobilePreviewAspectRatio(10));
  const at35 = parse(computeMobilePreviewAspectRatio(35));
  const at55 = parse(computeMobilePreviewAspectRatio(55));
  const at75 = parse(computeMobilePreviewAspectRatio(75));
  const at100 = parse(computeMobilePreviewAspectRatio(100));
  const atOver = parse(computeMobilePreviewAspectRatio(150));

  assert.equal(atMin, at35);
  assert.equal(atOver, at100);
  // Real phone screenshot measures ~1.41 width/height at default 55%
  assert.ok(at55 >= 1.35 && at55 <= 1.45, `expected ~1.40 at 55%, got ${at55}`);
  // Increasing boardMaxHeightPercent makes the field taller (lower width/height ratio)
  assert.ok(at35 > at55 && at55 > at75 && at75 > at100);

  const boardSrc = fs.readFileSync('src/components/BackgammonBoard.tsx', 'utf8');
  assert.ok(boardSrc.includes('computeMobilePreviewAspectRatio('));
  assert.ok(boardSrc.includes("previewMode && isForcedMobile ? 'flex-none min-h-[200px]' : 'flex-1'"));
});

