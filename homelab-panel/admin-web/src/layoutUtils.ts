import type { AuraFont, AuraMood, BottomBarItemId, EffectiveTheme, LayoutBackground, LayoutWidget, WidgetType } from './types';

export interface AuraMoodPalette {
  id: Exclude<AuraMood, 'auto'>;
  label: string;
  shortLabel: string;
  isDark: boolean;
  screenBg: string;
  ink: string;
  ink2: string;
  ink3: string;
  veil: string;
  pill: string;
  line: string;
  acc: string;
  acc2: string;
  accSoft: string;
  priBg: string;
  priInk: string;
  ok: string;
  halo1: string;
  halo2: string;
}

export const AURA_MOOD_PALETTES: Record<Exclude<AuraMood, 'auto'>, AuraMoodPalette> = {
  porcelain: {
    id: 'porcelain',
    label: '暖晨瓷白',
    shortLabel: '瓷白',
    isDark: false,
    screenBg:
      'radial-gradient(ellipse 65% 60% at 12% 14%, rgba(56, 189, 248, 0.17), transparent 68%), radial-gradient(ellipse 60% 62% at 88% 20%, rgba(251, 191, 36, 0.18), transparent 64%), radial-gradient(ellipse 70% 65% at 50% 100%, rgba(226, 232, 240, 0.56), transparent 68%), linear-gradient(155deg, #F7F9FC 0%, #F1F5F9 56%, #F6F3EE 100%)',
    ink: '#0F172A',
    ink2: 'rgba(15, 23, 42, 0.66)',
    ink3: 'rgba(15, 23, 42, 0.42)',
    veil: 'rgba(15, 23, 42, 0.04)',
    pill: 'rgba(15, 23, 42, 0.058)',
    line: 'rgba(15, 23, 42, 0.09)',
    acc: '#0284C7',
    acc2: '#0D9488',
    accSoft: 'rgba(2, 132, 199, 0.11)',
    priBg: 'linear-gradient(135deg, #0F172A 0%, #1E293B 100%)',
    priInk: '#F8FAFC',
    ok: '#059669',
    halo1: 'rgba(56, 189, 248, 0.16)',
    halo2: 'rgba(251, 191, 36, 0.10)',
  },
  aurora: {
    id: 'aurora',
    label: '极光深海',
    shortLabel: '极光',
    isDark: true,
    screenBg:
      'radial-gradient(ellipse 68% 60% at 14% 16%, rgba(56, 189, 248, 0.25), transparent 68%), radial-gradient(ellipse 64% 68% at 86% 24%, rgba(45, 212, 191, 0.20), transparent 64%), radial-gradient(ellipse 72% 62% at 62% 96%, rgba(99, 102, 241, 0.24), transparent 66%), linear-gradient(155deg, #060B16 0%, #0A1628 52%, #071222 100%)',
    ink: '#F4F8FC',
    ink2: 'rgba(244, 248, 252, 0.72)',
    ink3: 'rgba(244, 248, 252, 0.44)',
    veil: 'rgba(255, 255, 255, 0.06)',
    pill: 'rgba(255, 255, 255, 0.088)',
    line: 'rgba(255, 255, 255, 0.11)',
    acc: '#5CE1E6',
    acc2: '#60A5FA',
    accSoft: 'rgba(92, 225, 230, 0.16)',
    priBg: 'linear-gradient(135deg, #38BDF8 0%, #2DD4BF 100%)',
    priInk: '#041A24',
    ok: '#34D399',
    halo1: 'rgba(56, 189, 248, 0.24)',
    halo2: 'rgba(45, 212, 191, 0.12)',
  },
  nebula: {
    id: 'nebula',
    label: '午夜星云',
    shortLabel: '星云',
    isDark: true,
    screenBg:
      'radial-gradient(ellipse 62% 58% at 18% 22%, rgba(168, 85, 247, 0.24), transparent 66%), radial-gradient(ellipse 62% 62% at 86% 74%, rgba(59, 130, 246, 0.22), transparent 66%), radial-gradient(ellipse 50% 45% at 72% 16%, rgba(236, 72, 153, 0.12), transparent 62%), linear-gradient(160deg, #05050B 0%, #0D0C1D 54%, #090814 100%)',
    ink: '#F5F3FF',
    ink2: 'rgba(245, 243, 255, 0.70)',
    ink3: 'rgba(245, 243, 255, 0.42)',
    veil: 'rgba(255, 255, 255, 0.055)',
    pill: 'rgba(255, 255, 255, 0.082)',
    line: 'rgba(255, 255, 255, 0.10)',
    acc: '#C4B5FD',
    acc2: '#60A5FA',
    accSoft: 'rgba(167, 139, 250, 0.17)',
    priBg: 'linear-gradient(135deg, #A78BFA 0%, #60A5FA 100%)',
    priInk: '#0C0A1A',
    ok: '#34D399',
    halo1: 'rgba(168, 85, 247, 0.24)',
    halo2: 'rgba(96, 165, 250, 0.13)',
  },
  dusk: {
    id: 'dusk',
    label: '暖琥暮霭',
    shortLabel: '暮霭',
    isDark: true,
    screenBg:
      'radial-gradient(ellipse 68% 62% at 80% 18%, rgba(251, 146, 60, 0.28), transparent 64%), radial-gradient(ellipse 66% 62% at 16% 84%, rgba(244, 63, 94, 0.16), transparent 66%), linear-gradient(155deg, #171110 0%, #231817 52%, #141016 100%)',
    ink: '#FCF5EE',
    ink2: 'rgba(252, 245, 238, 0.72)',
    ink3: 'rgba(252, 245, 238, 0.44)',
    veil: 'rgba(255, 238, 220, 0.06)',
    pill: 'rgba(255, 238, 220, 0.088)',
    line: 'rgba(255, 238, 220, 0.11)',
    acc: '#FBBF24',
    acc2: '#FB923C',
    accSoft: 'rgba(251, 191, 36, 0.16)',
    priBg: 'linear-gradient(135deg, #FBBF24 0%, #F97316 100%)',
    priInk: '#1C1006',
    ok: '#4ADE80',
    halo1: 'rgba(251, 146, 60, 0.24)',
    halo2: 'rgba(251, 191, 36, 0.12)',
  },
};

export const AURA_MOOD_OPTIONS: { id: AuraMood; label: string; shortLabel: string }[] = [
  { id: 'auto', label: '自动昼夜', shortLabel: '自动' },
  { id: 'aurora', label: '极光深海', shortLabel: '极光' },
  { id: 'porcelain', label: '暖晨瓷白', shortLabel: '瓷白' },
  { id: 'nebula', label: '午夜星云', shortLabel: '星云' },
  { id: 'dusk', label: '暖琥暮霭', shortLabel: '暮霭' },
];

export const AURA_SURF_OPTIONS: { id: 'pure' | 'veil'; label: string; shortLabel: string }[] = [
  { id: 'pure', label: '纯无界融底', shortLabel: '纯无界' },
  { id: 'veil', label: '极淡雾面', shortLabel: '极淡雾面' },
];

export const AURA_FONT_OPTIONS: {
  id: AuraFont;
  label: string;
  family: string;
  weight: number;
  letterSpacing: string;
}[] = [
  { id: 'thin', label: '优雅细体', family: '"LX04Thin", "Noto Sans CJK SC", sans-serif', weight: 200, letterSpacing: '-0.04em' },
  { id: 'geo', label: '几何均衡', family: '"LX04Geo", "Noto Sans CJK SC", sans-serif', weight: 400, letterSpacing: '-0.03em' },
  { id: 'mono', label: '精密等宽', family: '"LX04Mono", "Noto Sans CJK SC", monospace', weight: 300, letterSpacing: '-0.055em' },
];

export function resolveAuraPalette(mood: AuraMood, fallbackTheme: EffectiveTheme): AuraMoodPalette {
  if (mood === 'auto') {
    return fallbackTheme === 'dark' ? AURA_MOOD_PALETTES.aurora : AURA_MOOD_PALETTES.porcelain;
  }
  return AURA_MOOD_PALETTES[mood] ?? AURA_MOOD_PALETTES.porcelain;
}

export function getAuraFontSpec(font: AuraFont) {
  return AURA_FONT_OPTIONS.find((f) => f.id === font) ?? AURA_FONT_OPTIONS[0];
}

export interface BottomBarItemMeta {
  id: BottomBarItemId;
  label: string;
  previewLabel: string;
  primary?: boolean;
}

export const BOTTOM_BAR_CATALOG: BottomBarItemMeta[] = [
  { id: 'ask', label: '问助手', previewLabel: '问助手', primary: true },
  { id: 'mihome', label: '米家', previewLabel: '米家' },
  { id: 'preset', label: '换主题', previewLabel: '换主题' },
  { id: 'night', label: '昼夜切换', previewLabel: '夜间' },
  { id: 'details', label: '详情', previewLabel: '详情' },
  { id: 'voice_live', label: '立即对话', previewLabel: '对话', primary: true },
  { id: 'mode', label: '模式切换', previewLabel: '桌搭' },
  { id: 'settings', label: '系统设置', previewLabel: '设置' },
  { id: 'clock', label: '原厂时钟', previewLabel: '时钟' },
  { id: 'briefing', label: '播报晨报', previewLabel: '晨报', primary: true },
];

export const BOTTOM_BAR_META_MAP: Record<BottomBarItemId, BottomBarItemMeta> = BOTTOM_BAR_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<BottomBarItemId, BottomBarItemMeta>,
);

export const DEFAULT_BOTTOM_BAR_ITEMS: BottomBarItemId[] = ['ask', 'mihome', 'preset', 'night', 'details'];

export function normalizeWidgetButtons(raw?: BottomBarItemId[] | null): BottomBarItemId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_BOTTOM_BAR_ITEMS];
  const validIds = new Set<string>(BOTTOM_BAR_CATALOG.map((b) => b.id));
  const out: BottomBarItemId[] = [];
  for (const id of raw) {
    if (validIds.has(id) && !out.includes(id)) {
      out.push(id);
    }
    if (out.length >= 5) break;
  }
  return out.length >= 1 ? out : [...DEFAULT_BOTTOM_BAR_ITEMS];
}

export function normalizeBottomBarItems(raw?: BottomBarItemId[] | null): BottomBarItemId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_BOTTOM_BAR_ITEMS];
  const validIds = new Set<string>(BOTTOM_BAR_CATALOG.map((b) => b.id));
  const out: BottomBarItemId[] = [];
  for (const id of raw) {
    if (validIds.has(id) && !out.includes(id)) {
      out.push(id);
    }
    if (out.length >= 5) break;
  }
  return out.length >= 2 ? out : [...DEFAULT_BOTTOM_BAR_ITEMS];
}

export const CANVAS_W = 800;
export const CANVAS_H_FULL = 480;
export const CANVAS_H_BAR = 414;
export const GRID_COLS = 12;
export const GRID_ROWS = 6;
export const GRID_PAD_X = 16;
export const GRID_PAD_Y = 14;
export const GRID_GAP = 10;

export const DEFAULT_BACKGROUND: LayoutBackground = {
  type: 'theme',
  color: '#0F172A',
  gradient: 'aurora',
  image: '',
  dim: 0.25,
  card_opacity: 0.82,
  text_tone: 'auto',
};

export interface GradientPreset {
  id: string;
  label: string;
  css: string;
  tone: 'light' | 'dark';
}

export const GRADIENT_PRESETS: GradientPreset[] = [
  { id: 'aurora', label: '极光夜色', css: 'linear-gradient(135deg, #0b132b 0%, #1c2541 48%, #0f4c5c 100%)', tone: 'light' },
  { id: 'sunset', label: '日落琥珀', css: 'linear-gradient(135deg, #2b1055 0%, #753a88 50%, #cc2b5e 100%)', tone: 'light' },
  { id: 'ocean', label: '深海蔚蓝', css: 'linear-gradient(135deg, #071952 0%, #0b666a 55%, #1d4ed8 100%)', tone: 'light' },
  { id: 'forest', label: '松林静谧', css: 'linear-gradient(135deg, #0b241c 0%, #14532d 55%, #0f766e 100%)', tone: 'light' },
  { id: 'lavender', label: '暮色薰衣草', css: 'linear-gradient(135deg, #1e1b4b 0%, #4c1d95 55%, #312e81 100%)', tone: 'light' },
  { id: 'warm_paper', label: '暖光米白', css: 'linear-gradient(135deg, #fdf6ec 0%, #f5ebe0 55%, #e8eef7 100%)', tone: 'dark' },
];

export const GRADIENT_MAP: Record<string, GradientPreset> = GRADIENT_PRESETS.reduce(
  (acc, g) => {
    acc[g.id] = g;
    return acc;
  },
  {} as Record<string, GradientPreset>,
);

export const SOLID_SWATCHES = [
  '#0F172A',
  '#111827',
  '#1E293B',
  '#0B3B3C',
  '#312E81',
  '#4C1D3D',
  '#F8FAFC',
  '#FDF6EC',
];

export function normalizeBackground(bg?: Partial<LayoutBackground> | null): LayoutBackground {
  if (!bg) return { ...DEFAULT_BACKGROUND };
  const type = bg.type === 'solid' || bg.type === 'gradient' || bg.type === 'image' ? bg.type : 'theme';
  const color = /^#[0-9a-fA-F]{6}$/.test(bg.color ?? '') ? (bg.color as string) : DEFAULT_BACKGROUND.color;
  const gradient = bg.gradient && GRADIENT_MAP[bg.gradient] ? bg.gradient : 'aurora';
  const image =
    typeof bg.image === 'string' &&
    (bg.image.startsWith('/static/assets/backgrounds/') || bg.image.startsWith('/media/backgrounds/'))
      ? bg.image
      : '';
  const dim = typeof bg.dim === 'number' ? clampNum(bg.dim, 0, 0.75) : DEFAULT_BACKGROUND.dim;
  const card_opacity = typeof bg.card_opacity === 'number' ? clampNum(bg.card_opacity, 0.35, 1) : DEFAULT_BACKGROUND.card_opacity;
  const text_tone = bg.text_tone === 'light' || bg.text_tone === 'dark' ? bg.text_tone : 'auto';
  return { type, color, gradient, image, dim, card_opacity, text_tone };
}

export function resolveBgTone(bg: LayoutBackground, fallbackTheme: EffectiveTheme): 'light' | 'dark' {
  if (bg.type === 'theme') {
    return fallbackTheme === 'dark' ? 'light' : 'dark';
  }
  if (bg.text_tone === 'light' || bg.text_tone === 'dark') {
    return bg.text_tone;
  }
  if (bg.type === 'solid') {
    const hex = bg.color.replace('#', '');
    if (hex.length === 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.62 ? 'dark' : 'light';
    }
    return 'light';
  }
  if (bg.type === 'gradient') {
    return GRADIENT_MAP[bg.gradient]?.tone ?? 'light';
  }
  return 'light';
}

export interface WidgetMeta {
  type: WidgetType;
  label: string;
  desc: string;
  minW: number;
  minH: number;
  defaultW: number;
  defaultH: number;
  maxCount?: number;
}

export const WIDGET_CATALOG: WidgetMeta[] = [
  { type: 'clock', label: '时钟与日期', desc: '时间、星期与农历', minW: 3, minH: 1, defaultW: 7, defaultH: 2 },
  { type: 'time_only', label: '纯时钟', desc: '超大纯时间数字显示', minW: 2, minH: 1, defaultW: 5, defaultH: 2 },
  { type: 'date_only', label: '纯日期', desc: '日期、星期、农历与城市', minW: 2, minH: 1, defaultW: 5, defaultH: 1 },
  { type: 'weather', label: '天气卡片', desc: '单高宽条展示更多详情', minW: 3, minH: 1, defaultW: 7, defaultH: 2 },
  { type: 'mascot', label: '助手动态形象', desc: '形象与动效（每页限1个）', minW: 3, minH: 2, defaultW: 5, defaultH: 6, maxCount: 1 },
  { type: 'network', label: '网络与网速', desc: '延迟、上下行与设备', minW: 3, minH: 2, defaultW: 4, defaultH: 2 },
  { type: 'homelab', label: 'Homelab 资源', desc: 'CPU 与内存进度条', minW: 3, minH: 2, defaultW: 3, defaultH: 2 },
  { type: 'services', label: '核心服务墙', desc: 'Muse/Voice 等在线点', minW: 3, minH: 2, defaultW: 5, defaultH: 2 },
  { type: 'mini_bar', label: '极简状态条', desc: '单行延迟网速与负载', minW: 4, minH: 1, defaultW: 7, defaultH: 1 },
  { type: 'quick_actions', label: '快捷按钮栏', desc: '1–5个自由按钮（支持横排/竖排）', minW: 2, minH: 1, defaultW: 12, defaultH: 1 },
  { type: 'note', label: '自定义文字', desc: '便签、提醒或标语', minW: 3, minH: 1, defaultW: 5, defaultH: 1 },
];

export const WIDGET_META_MAP: Record<WidgetType, WidgetMeta> = WIDGET_CATALOG.reduce(
  (acc, item) => {
    acc[item.type] = item;
    return acc;
  },
  {} as Record<WidgetType, WidgetMeta>,
);

export function getGridMetrics(showBottomBar: boolean) {
  const canvasH = showBottomBar ? CANVAS_H_BAR : CANVAS_H_FULL;
  const cellW = (CANVAS_W - 2 * GRID_PAD_X - (GRID_COLS - 1) * GRID_GAP) / GRID_COLS;
  const cellH = (canvasH - 2 * GRID_PAD_Y - (GRID_ROWS - 1) * GRID_GAP) / GRID_ROWS;
  return { canvasH, cellW, cellH };
}

export function calcWidgetRect(
  w: Pick<LayoutWidget, 'x' | 'y' | 'w' | 'h'>,
  showBottomBar: boolean,
) {
  const { cellW, cellH } = getGridMetrics(showBottomBar);
  return {
    left: Math.round(GRID_PAD_X + w.x * (cellW + GRID_GAP)),
    top: Math.round(GRID_PAD_Y + w.y * (cellH + GRID_GAP)),
    width: Math.round(w.w * cellW + (w.w - 1) * GRID_GAP),
    height: Math.round(w.h * cellH + (w.h - 1) * GRID_GAP),
  };
}

export function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function rectsOverlap(
  a: Pick<LayoutWidget, 'x' | 'y' | 'w' | 'h'>,
  b: Pick<LayoutWidget, 'x' | 'y' | 'w' | 'h'>,
): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function hasCollision(
  widgets: LayoutWidget[],
  candidate: Pick<LayoutWidget, 'x' | 'y' | 'w' | 'h'>,
  ignoreId?: string,
): boolean {
  if (
    candidate.x < 0 ||
    candidate.y < 0 ||
    candidate.x + candidate.w > GRID_COLS ||
    candidate.y + candidate.h > GRID_ROWS
  ) {
    return true;
  }
  return widgets.some((item) => item.id !== ignoreId && rectsOverlap(item, candidate));
}

export function findFreeSlot(
  widgets: LayoutWidget[],
  w: number,
  h: number,
): { x: number; y: number } | null {
  for (let y = 0; y <= GRID_ROWS - h; y++) {
    for (let x = 0; x <= GRID_COLS - w; x++) {
      if (!hasCollision(widgets, { x, y, w, h })) {
        return { x, y };
      }
    }
  }
  // Fallback: try compacting to minimum size if requested default doesn't fit
  return null;
}

export function makeWidgetId(type: WidgetType): string {
  const rand = Math.random().toString(36).slice(2, 6);
  return `w_${type}_${rand}`;
}

export function makeLayoutId(): string {
  const rand = Math.random().toString(36).slice(2, 6);
  return `custom_${Date.now().toString(36).slice(-4)}${rand}`;
}
