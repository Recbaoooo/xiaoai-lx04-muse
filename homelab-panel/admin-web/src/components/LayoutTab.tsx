import { type ChangeEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GlassButton, GlassSegmented, GlassSlider, GlassSwitch } from '@zakisheriff/liquid-glass';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CloudSun,
  Copy,
  Image as ImageIcon,
  LayoutGrid,
  Minus,
  Plus,
  Send,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { deleteBackground, fetchBackgrounds, uploadBackground } from '../api';
import {
  AURA_FONT_OPTIONS,
  AURA_MOOD_OPTIONS,
  AURA_SURF_OPTIONS,
  BOTTOM_BAR_CATALOG,
  BOTTOM_BAR_META_MAP,
  CANVAS_H_FULL,
  CANVAS_W,
  DEFAULT_BACKGROUND,
  DEFAULT_BOTTOM_BAR_ITEMS,
  GRADIENT_MAP,
  GRADIENT_PRESETS,
  GRID_COLS,
  GRID_ROWS,
  SOLID_SWATCHES,
  WIDGET_CATALOG,
  WIDGET_META_MAP,
  calcWidgetRect,
  clampNum,
  findFreeSlot,
  getAuraFontSpec,
  getGridMetrics,
  hasCollision,
  makeLayoutId,
  makeWidgetId,
  normalizeBackground,
  normalizeBottomBarItems,
  normalizeWidgetButtons,
  resolveAuraPalette,
  resolveBgTone,
  type AuraMoodPalette,
} from '../layoutUtils';
import type {
  AuraFont,
  AuraMood,
  AuraSurf,
  BackgroundItem,
  BackgroundTextTone,
  BackgroundType,
  BottomBarItemId,
  DashboardData,
  EffectiveTheme,
  LayoutBackground,
  LayoutPreset,
  LayoutWidget,
  WidgetType,
} from '../types';

interface LayoutTabProps {
  dashboard: DashboardData | null;
  layouts: LayoutPreset[];
  activeLayoutId: string;
  auraMood: AuraMood;
  auraSurf: AuraSurf;
  auraFont: AuraFont;
  isCustomModeActive: boolean;
  saving: boolean;
  onChangeLayouts: (nextLayouts: LayoutPreset[], nextActiveId: string) => void;
  onUpdateAura: (patch: { aura_mood?: AuraMood; aura_surf?: AuraSurf; aura_font?: AuraFont }) => void;
  onSaveAndPush: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

interface DragState {
  id: string;
  mode: 'move' | 'resize';
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  curX: number;
  curY: number;
  curW: number;
  curH: number;
  valid: boolean;
}

function cropImageTo800x480(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片失败'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = 800;
        canvas.height = 480;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('浏览器不支持画布裁剪'));
          return;
        }
        const targetRatio = 800 / 480;
        const imgRatio = img.width / Math.max(1, img.height);
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (imgRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 800, 480);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function renderClockParts(timeStr: string, accColor: string) {
  const parts = String(timeStr || '--:--').split(':');
  if (parts.length === 2) {
    return (
      <>
        <span>{parts[0]}</span>
        <span style={{ color: accColor, margin: '0 0.035em', opacity: 0.85 }}>:</span>
        <span>{parts[1]}</span>
      </>
    );
  }
  return timeStr;
}

function calcTempDotPct(temp?: string, low?: string, high?: string): number {
  const t = parseFloat(String(temp ?? ''));
  const lo = parseFloat(String(low ?? ''));
  const hi = parseFloat(String(high ?? ''));
  if (Number.isNaN(t) || Number.isNaN(lo) || Number.isNaN(hi) || hi <= lo) return 50;
  return clampNum(((t - lo) / (hi - lo)) * 100, 6, 94);
}

function renderWidgetPreviewContent(
  w: LayoutWidget,
  rect: { width: number; height: number },
  dashboard: DashboardData | null,
  textTone: 'light' | 'dark',
  hasCustomBg: boolean,
  palette: AuraMoodPalette,
  fontSpec: { family: string; weight: number; letterSpacing: string },
) {
  const isLightText = textTone === 'light';
  const fs = typeof w.font_scale === 'number' && w.font_scale > 0 ? w.font_scale : 1.0;
  const muted = hasCustomBg ? (isLightText ? 'rgba(248,250,252,0.82)' : 'rgba(15,23,42,0.72)') : palette.ink2;
  const acc = hasCustomBg ? (isLightText ? '#5CE1E6' : '#0284C7') : palette.acc;
  const acc2 = hasCustomBg ? (isLightText ? '#60A5FA' : '#0D9488') : palette.acc2;
  const dotGreen = isLightText ? '#34D399' : '#059669';
  const dotRed = isLightText ? '#F87171' : '#DC2626';
  const trackBg = isLightText ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.12)';
  const pillBg = hasCustomBg ? (isLightText ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.68)') : palette.pill;
  const badgeFg = isLightText ? '#F8FAFC' : '#0F172A';
  const halo1 = hasCustomBg ? (isLightText ? 'rgba(56,189,248,0.22)' : 'rgba(56,189,248,0.16)') : palette.halo1;
  const halo2 = hasCustomBg ? (isLightText ? 'rgba(45,212,191,0.11)' : 'rgba(251,191,36,0.10)') : palette.halo2;
  const dispStyle = {
    fontFamily: fontSpec.family,
    fontWeight: fontSpec.weight,
    letterSpacing: fontSpec.letterSpacing,
    fontVariantNumeric: 'tabular-nums' as const,
  };

  const dDate = dashboard?.date ?? '12月27日';
  const dTime = dashboard?.time ?? '15:30';
  const dWeekday = dashboard?.weekday ?? '星期日';
  const dWeek = `${dWeekday} ${dDate.replace('月', '/').replace('日', '')}`;
  const dSub = dashboard ? `${dashboard.lunar ? `${dashboard.lunar} · ` : ''}${dashboard.city}` : '农历 · 北京';
  const wx = dashboard?.weather;
  const aqiTone = wx?.aqi_tone || 'good';
  const aqiColors =
    hasCustomBg && isLightText
      ? aqiTone === 'ok'
        ? { fg: '#7DD3FC', bg: 'rgba(56,189,248,0.22)' }
        : aqiTone === 'mid'
          ? { fg: '#FDE68A', bg: 'rgba(251,191,36,0.22)' }
          : aqiTone === 'bad'
            ? { fg: '#FECACA', bg: 'rgba(248,113,113,0.22)' }
            : { fg: '#6EE7B7', bg: 'rgba(52,211,153,0.20)' }
      : aqiTone === 'ok'
        ? { fg: acc, bg: 'rgba(56,189,248,0.16)' }
        : aqiTone === 'mid'
          ? { fg: isLightText ? '#FBBF24' : '#D97706', bg: 'rgba(251,191,36,0.18)' }
          : aqiTone === 'bad'
            ? { fg: dotRed, bg: 'rgba(248,113,113,0.18)' }
            : { fg: dotGreen, bg: isLightText ? 'rgba(52,211,153,0.16)' : 'rgba(5,150,105,0.12)' };
  const aqiBg = aqiColors.bg;
  const aqiFg = aqiColors.fg;
  const net = dashboard?.network;
  const lab = dashboard?.homelab;
  const muse = dashboard?.muse;
  const mascotUrl =
    isLightText && muse?.media?.has_night_idle && muse?.media?.idle_night_url
      ? muse.media.idle_night_url
      : muse?.media?.idle_url || '/media/mascot/idle';

  if (w.type === 'clock') {
    const stacked = rect.width < 290 && rect.height >= 96;
    const showMeta = rect.width >= 200 || stacked;
    const clockSz = stacked
      ? Math.round(clampNum(Math.min(rect.width * 0.3, rect.height * 0.42), 28, 112) * fs)
      : Math.round(clampNum(Math.min(rect.height * 0.68, rect.width * (showMeta ? 0.185 : 0.24)), 30, 128) * fs);
    const weekSz = Math.round(clampNum(clockSz * 0.25, 13, 24));
    const subSz = Math.round(clampNum(clockSz * 0.18, 11, 18));
    const showSub = rect.height >= 64;
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: stacked ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: stacked ? 'center' : 'flex-start',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            ...dispStyle,
            fontSize: `${clockSz}px`,
            lineHeight: 0.94,
            whiteSpace: 'nowrap',
          }}
        >
          {renderClockParts(dTime, acc)}
        </div>
        {showMeta && (
          <div
            style={{
              marginLeft: stacked ? 0 : '14px',
              marginTop: stacked ? '6px' : 0,
              textAlign: stacked ? 'center' : 'left',
              minWidth: 0,
              overflow: 'hidden',
            }}
          >
            <div style={{ fontSize: `${weekSz}px`, fontWeight: 600, lineHeight: 1.24, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {dWeek}
            </div>
            {showSub && (
              <div style={{ marginTop: '4px', fontSize: `${subSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {dSub}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  if (w.type === 'time_only') {
    const timeSz = Math.round(clampNum(Math.min(rect.height * 0.84, rect.width * 0.295), 24, 164) * fs);
    return (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        <div
          style={{
            ...dispStyle,
            fontSize: `${timeSz}px`,
            lineHeight: 0.94,
            whiteSpace: 'nowrap',
          }}
        >
          {renderClockParts(dTime, acc)}
        </div>
      </div>
    );
  }

  if (w.type === 'date_only') {
    const isSingleDate = rect.height < 86 && rect.width >= 300;
    if (isSingleDate) {
      const dLineSz = Math.round(clampNum(Math.min(rect.height * 0.44, rect.width * 0.052), 13, 26) * fs);
      const tail = rect.width < 340 ? (dashboard?.lunar || dashboard?.city || '') : dSub;
      return (
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', overflow: 'hidden' }}>
          <div style={{ fontSize: `${dLineSz}px`, fontWeight: 600, letterSpacing: '0.02em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {`${dDate} ${dWeekday}${tail ? ` · ${tail}` : ''}`}
          </div>
        </div>
      );
    }
    const dMainSz = Math.round(clampNum(Math.min(rect.height * 0.3, rect.width * 0.095), 15, 32) * fs);
    const dSubSz = Math.round(clampNum(dMainSz * 0.72, 12, 22));
    return (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
        <div style={{ fontSize: `${dMainSz}px`, fontWeight: 600, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {`${dDate} ${dWeekday}`}
        </div>
        {rect.height >= 64 && (
          <div style={{ marginTop: '4px', fontSize: `${dSubSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {dSub}
          </div>
        )}
      </div>
    );
  }

  if (w.type === 'weather') {
    const isWideSingle = rect.height < 92 && rect.width >= 360;
    const isCompactSq = rect.width < 240 && rect.height >= 92;
    const pText = String(wx?.precip_text ?? '无降水').replace('今日', '');
    if (isWideSingle) {
      const wiSz = Math.round(clampNum(rect.height * 0.62 * fs, 24, Math.min(46, Math.round(rect.height * 0.72))));
      const wtSz = Math.round(clampNum(rect.height * 0.5 * fs, 20, Math.min(36, Math.round(rect.height * 0.58))));
      const wcSz = Math.round(clampNum(wtSz * 0.54, 13, 20));
      const wmSz = Math.round(clampNum(wtSz * 0.44, 12, 16));
      const parts: string[] = [];
      if (rect.width >= 660 && dashboard?.city) parts.push(dashboard.city);
      if (rect.width >= 540) parts.push(pText);
      parts.push(`湿 ${wx?.humidity ?? '--'}`);
      parts.push(wx?.wind ?? '--');
      return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', height: '100%', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, whiteSpace: 'nowrap' }}>
            <CloudSun size={wiSz} color="#F59E0B" style={{ flexShrink: 0, marginRight: '8px' }} />
            <span style={{ ...dispStyle, fontSize: `${wtSz}px`, lineHeight: 1, marginRight: '8px' }}>
              {wx?.temp ?? '--'}°
            </span>
            <span style={{ fontSize: `${wcSz}px`, fontWeight: 600, marginRight: '8px' }}>{wx?.condition ?? '晴'}</span>
            <span style={{ fontSize: `${wmSz}px`, fontWeight: 500, color: muted, marginRight: '8px' }}>
              {wx?.low ?? '--'}°/{wx?.high ?? '--'}°
            </span>
            <span
              style={{
                fontSize: `${Math.max(10.5, wmSz - 1)}px`,
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '999px',
                background: aqiBg,
                color: aqiFg,
              }}
            >
              {wx?.aqi_label ?? '空气优'}{wx?.aqi ? ` ${wx.aqi}` : ''}
            </span>
          </div>
          {rect.width >= 420 && (
            <div style={{ minWidth: 0, marginLeft: '12px', fontSize: `${wmSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', textAlign: 'right' }}>
              {parts.join(' · ')}
            </div>
          )}
        </div>
      );
    }

    if (isCompactSq) {
      const ciSz = Math.round(clampNum(rect.height * 0.34 * fs, 28, 46));
      const ctSz = Math.round(clampNum(rect.height * 0.28 * fs, 24, 40));
      const cmSz = Math.round(clampNum(13.5 * fs, 12, 16));
      return (
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: '100%', height: '100%', overflow: 'hidden' }}>
          <div style={{ display: 'flex', alignItems: 'center', whiteSpace: 'nowrap' }}>
            <CloudSun size={ciSz} color="#F59E0B" style={{ flexShrink: 0, marginRight: '6px' }} />
            <span style={{ ...dispStyle, fontSize: `${ctSz}px`, lineHeight: 1 }}>
              {wx?.temp ?? '--'}°
            </span>
          </div>
          <div style={{ marginTop: '6px', fontSize: `${cmSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {wx?.condition ?? '晴'} · {wx?.low ?? '--'}°/{wx?.high ?? '--'}°
          </div>
        </div>
      );
    }

    const iconSz = Math.round(clampNum(Math.min(rect.height * 0.54, rect.width * 0.15), 28, 60) * fs);
    const tempSz = Math.round(clampNum(Math.min(rect.height * 0.44, rect.width * 0.13), 24, 58) * fs);
    const condSz = Math.round(clampNum(tempSz * 0.4, 13, 22));
    const metaSz = Math.round(clampNum(tempSz * 0.32, 11, 16));
    const showRange = rect.height >= 108 && rect.width >= 260;
    const showDetail = rect.height >= 92 && rect.width >= 280;
    const showAqi = rect.width >= 240;
    const cityPrefix = rect.width >= 420 && dashboard?.city ? `${dashboard.city} · ` : '';
    const dotPct = calcTempDotPct(wx?.temp, wx?.low, wx?.high);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: '100%', height: '100%', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', width: '100%', overflow: 'hidden' }}>
          <CloudSun
            size={iconSz}
            color="#F59E0B"
            style={{ flexShrink: 0, marginRight: '10px' }}
          />
          <span style={{ ...dispStyle, fontSize: `${tempSz}px`, lineHeight: 1, marginRight: '10px', flexShrink: 0 }}>
            {wx?.temp ?? '--'}°
          </span>
          <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
              <span style={{ fontSize: `${condSz}px`, fontWeight: 600 }}>{wx?.condition ?? '晴'}</span>
              {rect.width >= 300 && !showRange && (
                <span style={{ fontSize: `${metaSz}px`, fontWeight: 500, color: muted }}>
                  {wx?.low ?? '--'}°/{wx?.high ?? '--'}°
                </span>
              )}
              {showAqi && (
                <span
                  style={{
                    fontSize: `${Math.max(10.5, metaSz - 1)}px`,
                    fontWeight: 600,
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: aqiBg,
                    color: aqiFg,
                  }}
                >
                  {wx?.aqi_label ?? '空气优'}{wx?.aqi ? ` ${wx.aqi}` : ''}
                </span>
              )}
            </div>
            {showDetail && (
              <div style={{ marginTop: '4px', fontSize: `${metaSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {cityPrefix}{pText} · 湿 {wx?.humidity ?? '--'} · {wx?.wind ?? '--'}
              </div>
            )}
          </div>
        </div>
        {showRange && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px', width: '100%' }}>
            <span style={{ fontSize: '11px', fontWeight: 500, color: muted, fontVariantNumeric: 'tabular-nums' }}>{wx?.low ?? '--'}°</span>
            <div style={{ position: 'relative', flex: 1, height: '4px', borderRadius: '99px', background: trackBg }}>
              <div style={{ position: 'absolute', left: '12%', right: '12%', top: 0, bottom: 0, borderRadius: '99px', background: 'linear-gradient(90deg, #38BDF8 0%, #5CE1E6 50%, #FBBF24 100%)', opacity: 0.78 }} />
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: `${dotPct.toFixed(1)}%`,
                  width: '9px',
                  height: '9px',
                  borderRadius: '50%',
                  background: '#FFFFFF',
                  transform: 'translate(-50%, -50%)',
                  boxShadow: `0 0 8px ${acc}`,
                }}
              />
            </div>
            <span style={{ fontSize: '11px', fontWeight: 500, color: muted, fontVariantNumeric: 'tabular-nums' }}>{wx?.high ?? '--'}°</span>
          </div>
        )}
      </div>
    );
  }

  if (w.type === 'mascot') {
    const isHorizMascot = rect.height < 116 && rect.width >= 220;
    if (isHorizMascot) {
      const hSz = Math.round(clampNum(rect.height - 18, 48, 86));
      return (
        <div style={{ display: 'flex', alignItems: 'center', width: '100%', height: '100%', padding: '0 8px', gap: '12px', overflow: 'hidden' }}>
          <div
            style={{
              width: `${hSz}px`,
              height: `${hSz}px`,
              borderRadius: '50%',
              overflow: 'hidden',
              background: '#FFFFFF',
              flexShrink: 0,
              boxShadow: `0 0 20px ${halo1}`,
            }}
          >
            <img
              src={mascotUrl}
              alt={muse?.name || 'Muse'}
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
            />
          </div>
          <div style={{ minWidth: 0, flex: 1, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '15px', fontWeight: 600 }}>
              <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: muse?.online === false ? dotRed : dotGreen, flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {muse?.online === false ? `${muse?.name || 'Muse'}离线` : `${muse?.name || 'Muse'}在线`}
              </span>
            </div>
            <div style={{ marginTop: '3px', fontSize: '12px', color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {muse?.reminder || '喊「你好缪斯 / Hey Muse」'}
            </div>
          </div>
        </div>
      );
    }

    const showRemind = rect.height >= 220 && rect.width >= 210;
    const reserveH = showRemind ? 72 : rect.height >= 160 ? 44 : 18;
    const stageSz = Math.round(clampNum(Math.min(rect.width - 24, rect.height - reserveH), 72, 250));
    const pillSz = Math.round(clampNum(14 * fs, 12, 18));
    const remSz = Math.round(clampNum(12.5 * fs, 11, 16));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', position: 'relative' }}>
        <div
          style={{
            position: 'relative',
            width: `${stageSz + 22}px`,
            height: `${stageSz + 22}px`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: '-14%',
              borderRadius: '50%',
              background: `radial-gradient(circle at 50% 50%, ${halo1} 0%, ${halo2} 42%, transparent 72%)`,
              pointerEvents: 'none',
            }}
          />
          <div
            style={{
              position: 'relative',
              width: `${stageSz}px`,
              height: `${stageSz}px`,
              borderRadius: '50%',
              overflow: 'hidden',
              background: '#FFFFFF',
              flexShrink: 0,
            }}
          >
            <img
              src={mascotUrl}
              alt={muse?.name || 'Muse'}
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', pointerEvents: 'none' }}
            />
          </div>
        </div>
        {rect.height >= 160 && (
          <div
            style={{
              marginTop: '12px',
              padding: '5px 14px',
              borderRadius: '999px',
              fontSize: `${pillSz}px`,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              background: pillBg,
              color: badgeFg,
              whiteSpace: 'nowrap',
            }}
          >
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: muse?.online === false ? dotRed : dotGreen }} />
            <span>{muse?.online === false ? `${muse?.name || 'Muse'}离线` : `${muse?.name || 'Muse'}在线`}</span>
          </div>
        )}
        {showRemind && (
          <div style={{ marginTop: '5px', fontSize: `${remSz}px`, fontWeight: 500, color: muted, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {muse?.reminder || '喊「你好缪斯 / Hey Muse」'}
          </div>
        )}
      </div>
    );
  }

  if (w.type === 'network') {
    const nTitleSz = Math.round(clampNum(14 * fs, 12, 18));
    const nCoef = rect.width < 220 ? 0.076 : 0.088;
    const nRateSz = Math.round(clampNum(Math.min(rect.width * nCoef, rect.height * 0.22), 13, 28) * fs);
    const nSubSz = Math.round(clampNum(12.5 * fs, 11, 15));
    const dUnit = (net?.down_unit ?? 'K/s').replace('/s', '');
    const uUnit = (net?.up_unit ?? 'K/s').replace('/s', '');
    return (
      <div style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: `${nTitleSz}px`, fontWeight: 600, color: muted }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: net?.online === false ? dotRed : dotGreen }} />
            网络
          </span>
          <span style={{ fontSize: `${Math.max(11, nTitleSz - 2)}px`, fontWeight: 700, color: acc, fontVariantNumeric: 'tabular-nums' }}>
            {net?.latency_ms != null ? `${net.latency_ms}ms` : '--ms'}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '10px', fontSize: `${nRateSz}px`, fontWeight: 600, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <span><span style={{ color: acc, fontSize: '0.78em', marginRight: '2px' }}>↓</span>{net?.down_val ?? '0'}<small style={{ fontSize: '0.65em', color: muted, marginLeft: '1px' }}>{dUnit}</small></span>
          <span><span style={{ color: acc, fontSize: '0.78em', marginRight: '2px' }}>↑</span>{net?.up_val ?? '0'}<small style={{ fontSize: '0.65em', color: muted, marginLeft: '1px' }}>{uUnit}</small></span>
        </div>
        {rect.height >= 96 && (
          <div style={{ marginTop: '5px', fontSize: `${nSubSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {net?.router_ok ? `${net.devices} 台在线 · 路由正常` : '连接软路由…'}
          </div>
        )}
      </div>
    );
  }

  if (w.type === 'homelab') {
    const lTitleSz = Math.round(clampNum(15 * fs, 12, 20));
    const lRowSz = Math.round(clampNum(13.5 * fs, 11, 18));
    const cpu = lab?.cpu_pct ?? 0;
    const mem = lab?.mem_pct ?? 0;
    return (
      <div style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: `${lTitleSz}px`, fontWeight: 600, color: muted, marginBottom: '6px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: acc }} />
          Homelab
        </div>
        <div style={{ marginBottom: '7px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: `${lRowSz}px`, marginBottom: '4px', color: muted, fontVariantNumeric: 'tabular-nums' }}>
            <span>CPU</span>
            <span>{cpu}%</span>
          </div>
          <div style={{ width: '100%', height: '3px', borderRadius: '99px', background: trackBg, overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(2, Math.min(100, cpu))}%`, height: '100%', borderRadius: '99px', background: `linear-gradient(90deg, ${acc}, ${acc2})` }} />
          </div>
        </div>
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: `${lRowSz}px`, marginBottom: '4px', color: muted, fontVariantNumeric: 'tabular-nums' }}>
            <span>内存</span>
            <span>{mem}%</span>
          </div>
          <div style={{ width: '100%', height: '3px', borderRadius: '99px', background: trackBg, overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(2, Math.min(100, mem))}%`, height: '100%', borderRadius: '99px', background: `linear-gradient(90deg, ${dotGreen}, ${acc})` }} />
          </div>
        </div>
      </div>
    );
  }

  if (w.type === 'services') {
    const svcCompact = rect.height <= 130;
    const sTitleSz = Math.round(clampNum((svcCompact ? 12.5 : 14) * fs, 11, 18));
    const sItemSz = Math.round(clampNum((svcCompact ? 12 : 13) * fs, 10.5, 16));
    const svcEntries = Object.entries(lab?.services ?? { Muse: true, Voice: true, DSH: true, Magpie: true, Ollama: true });
    return (
      <div style={{ width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: `${sTitleSz}px`, fontWeight: 600, color: muted, marginBottom: svcCompact ? '6px' : '8px' }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: acc }} />
          核心服务
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: svcCompact ? '5px' : '6px' }}>
          {svcEntries.map(([name, ok]) => (
            <div
              key={name}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: svcCompact ? '3px 9px' : '4px 11px',
                borderRadius: '999px',
                background: pillBg,
                fontSize: `${sItemSz}px`,
                fontWeight: 500,
                whiteSpace: 'nowrap',
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', flexShrink: 0, background: ok ? dotGreen : dotRed }} />
              <span>{name}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (w.type === 'mini_bar') {
    const miniSz = Math.round(clampNum(14 * fs, 12, 18));
    const dUnit = (net?.down_unit ?? 'K/s').replace('/s', '');
    const uUnit = (net?.up_unit ?? 'K/s').replace('/s', '');
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: `${miniSz}px`, fontWeight: 500, color: muted, whiteSpace: 'nowrap', overflow: 'hidden', fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ width: '7px', height: '7px', borderRadius: '50%', flexShrink: 0, background: net?.online === false ? dotRed : dotGreen }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {net?.latency_ms != null ? `${net.latency_ms}ms` : '--ms'} · ↓{net?.down_val ?? '0'}{dUnit} ↑{net?.up_val ?? '0'}{uUnit} · CPU {lab?.cpu_pct ?? 0}% · 内存 {lab?.mem_pct ?? 0}%
        </span>
      </div>
    );
  }

  if (w.type === 'quick_actions') {
    const qBtns = normalizeWidgetButtons(w.buttons);
    const isCol = rect.height > rect.width * 1.15;
    const isGrid = !isCol && rect.height >= 120 && qBtns.length >= 4 && rect.width < 420;
    const isGrid3 = isGrid && qBtns.length === 5;
    const perW = isCol ? rect.width : isGrid ? rect.width / 2 : rect.width / qBtns.length;
    const iconOnly = !isCol && !isGrid && perW < 64;
    const actSz = Math.round(clampNum((isCol ? 15 : perW < 76 ? 12.5 : 14.5) * fs, 11.5, 18));
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: isCol ? 'column' : 'row',
          flexWrap: isGrid ? 'wrap' : 'nowrap',
          alignItems: 'stretch',
          alignContent: isGrid ? 'space-between' : undefined,
          justifyContent: 'space-between',
          gap: isCol ? '7px' : isGrid ? '6px' : '7px',
          width: '100%',
          height: '100%',
        }}
      >
        {qBtns.map((bid, idx) => {
          const meta = BOTTOM_BAR_META_MAP[bid];
          const isPri = Boolean(meta.primary);
          const lbl = bid === 'night' ? (isLightText ? '日间' : '夜间') : meta.previewLabel;
          const isLastOdd = isGrid3 && idx === 4;
          return (
            <div
              key={bid}
              style={{
                flex: isGrid ? 'none' : 1,
                width: isGrid ? (isLastOdd ? '100%' : 'calc(50% - 3px)') : isCol ? '100%' : undefined,
                height: isGrid ? (isGrid3 ? 'calc(33.33% - 4px)' : 'calc(50% - 3px)') : isCol ? undefined : '100%',
                minWidth: 0,
                padding: iconOnly ? '0' : '0 8px',
                borderRadius: '999px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: `${actSz}px`,
                fontWeight: 600,
                background: isPri ? palette.priBg : pillBg,
                color: isPri ? palette.priInk : badgeFg,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
              }}
            >
              {iconOnly ? lbl.slice(0, 1) : lbl}
            </div>
          );
        })}
      </div>
    );
  }

  // note
  const noteSz = Math.round(clampNum(Math.min(rect.height * 0.34, rect.width * 0.085, 26), 12, 30) * fs);
  return (
    <div style={{ fontSize: `${noteSz}px`, fontWeight: 500, color: muted, textAlign: 'center', width: '100%', lineHeight: 1.28, overflow: 'hidden', wordBreak: 'break-word' }}>
      {w.text?.trim() || muse?.reminder || '喊「你好缪斯 / Hey Muse」'}
    </div>
  );
}

export function LayoutTab({
  dashboard,
  layouts,
  activeLayoutId,
  auraMood,
  auraSurf,
  auraFont,
  isCustomModeActive,
  saving,
  onChangeLayouts,
  onUpdateAura,
  onSaveAndPush,
  onToast,
}: LayoutTabProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [stageScale, setStageScale] = useState(0.9);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewTheme, setPreviewTheme] = useState<EffectiveTheme>(dashboard?.theme.effective ?? 'light');
  const previewThemeTouchedRef = useRef(false);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [bgItems, setBgItems] = useState<BackgroundItem[]>([]);
  const [uploadingBg, setUploadingBg] = useState(false);

  useEffect(() => {
    if (!previewThemeTouchedRef.current && dashboard?.theme.effective) {
      setPreviewTheme(dashboard.theme.effective);
    }
  }, [dashboard?.theme.effective]);

  const loadBgGallery = useCallback(async () => {
    try {
      const res = await fetchBackgrounds();
      setBgItems(res.items ?? []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadBgGallery();
  }, [loadBgGallery]);

  const activeLayout = useMemo(
    () => layouts.find((l) => l.id === activeLayoutId) ?? layouts[0],
    [layouts, activeLayoutId],
  );

  const selectedWidget = useMemo(
    () => activeLayout?.widgets.find((w) => w.id === selectedId) ?? null,
    [activeLayout, selectedId],
  );

  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    const update = () => {
      const avail = Math.max(240, node.clientWidth);
      setStageScale(Math.min(1, avail / CANVAS_W));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  if (!activeLayout) return null;

  const { cellW, cellH, canvasH } = getGridMetrics(activeLayout.show_bottom_bar);
  const mascotCount = activeLayout.widgets.filter((w) => w.type === 'mascot').length;
  const bg = normalizeBackground(activeLayout.background);
  const hasCustomBg = bg.type !== 'theme';
  const auraPalette = resolveAuraPalette(auraMood, previewTheme);
  const auraFontSpec = getAuraFontSpec(auraFont);
  const textTone = hasCustomBg ? resolveBgTone(bg, previewTheme) : auraPalette.isDark ? 'light' : 'dark';
  const barItems = normalizeBottomBarItems(activeLayout.bottom_bar_items);

  const updateActiveLayout = (updater: (cur: LayoutPreset) => LayoutPreset) => {
    const next = layouts.map((l) => (l.id === activeLayout.id ? updater(l) : l));
    onChangeLayouts(next, activeLayout.id);
  };

  const setBarItems = (nextItems: BottomBarItemId[]) => {
    updateActiveLayout((cur) => ({ ...cur, bottom_bar_items: nextItems }));
  };

  const moveBarItem = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= barItems.length) return;
    const copy = [...barItems];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    setBarItems(copy);
  };

  const removeBarItem = (id: BottomBarItemId) => {
    if (barItems.length <= 2) {
      onToast('底部栏至少保留 2 个按钮', false);
      return;
    }
    setBarItems(barItems.filter((x) => x !== id));
  };

  const addBarItem = (id: BottomBarItemId) => {
    if (barItems.includes(id)) return;
    if (barItems.length >= 5) {
      onToast('底部栏最多放置 5 个按钮，请先移除一个', false);
      return;
    }
    setBarItems([...barItems, id]);
  };

  const updateBackground = (patch: Partial<LayoutBackground>) => {
    updateActiveLayout((cur) => ({
      ...cur,
      background: normalizeBackground({ ...normalizeBackground(cur.background), ...patch }),
    }));
  };

  const handleUploadBgFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBg(true);
    try {
      const dataUrl = await cropImageTo800x480(file);
      const res = await uploadBackground(dataUrl);
      if (res.ok && res.url) {
        await loadBgGallery();
        updateBackground({ type: 'image', image: res.url });
        onToast('背景图片已裁剪并上传（点击“保存并推送”生效）');
      } else {
        onToast(`上传失败：${res.error ?? ''}`, false);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : '上传失败', false);
    } finally {
      setUploadingBg(false);
    }
  };

  const handleDeleteBgItem = async (name: string, url: string) => {
    try {
      const res = await deleteBackground(name);
      if (res.ok) {
        if (bg.image === url) {
          updateBackground({ type: 'theme', image: '' });
        }
        await loadBgGallery();
        onToast('已删除背景图片');
      }
    } catch {
      onToast('删除失败', false);
    }
  };

  const updateWidget = (id: string, patch: Partial<LayoutWidget>) => {
    updateActiveLayout((cur) => ({
      ...cur,
      widgets: cur.widgets.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    }));
  };

  const moveWidgetButton = (w: LayoutWidget, idx: number, delta: -1 | 1) => {
    const cur = normalizeWidgetButtons(w.buttons);
    const target = idx + delta;
    if (target < 0 || target >= cur.length) return;
    const copy = [...cur];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    updateWidget(w.id, { buttons: copy });
  };

  const removeWidgetButton = (w: LayoutWidget, id: BottomBarItemId) => {
    const cur = normalizeWidgetButtons(w.buttons);
    if (cur.length <= 1) {
      onToast('按钮栏至少保留 1 个按钮（也可直接移除整个组件）', false);
      return;
    }
    updateWidget(w.id, { buttons: cur.filter((x) => x !== id) });
  };

  const addWidgetButton = (w: LayoutWidget, id: BottomBarItemId) => {
    const cur = normalizeWidgetButtons(w.buttons);
    if (cur.includes(id)) return;
    if (cur.length >= 5) {
      onToast('单个按钮栏最多放 5 个按钮，可再添加另一个按钮栏组件', false);
      return;
    }
    updateWidget(w.id, { buttons: [...cur, id] });
  };

  const convertFixedBarToWidget = () => {
    const curBtns = [...barItems];
    const hasBottomRow = activeLayout.widgets.some((w) => w.y + w.h > 5);
    let nextWidgets = [...activeLayout.widgets];
    let addedId: string | null = null;
    if (!hasBottomRow) {
      const widget: LayoutWidget = {
        id: makeWidgetId('quick_actions'),
        type: 'quick_actions',
        x: 0,
        y: 5,
        w: 12,
        h: 1,
        font_scale: 1.0,
        text: '',
        buttons: curBtns,
      };
      nextWidgets.push(widget);
      addedId = widget.id;
    } else {
      const slot = findFreeSlot(nextWidgets, 5, 1) ?? findFreeSlot(nextWidgets, 2, 1);
      if (slot) {
        const ww = findFreeSlot(nextWidgets, 5, 1) ? 5 : 2;
        const widget: LayoutWidget = {
          id: makeWidgetId('quick_actions'),
          type: 'quick_actions',
          x: slot.x,
          y: slot.y,
          w: ww,
          h: 1,
          font_scale: 1.0,
          text: '',
          buttons: curBtns,
        };
        nextWidgets.push(widget);
        addedId = widget.id;
      }
    }
    updateActiveLayout((cur) => ({
      ...cur,
      show_bottom_bar: false,
      widgets: nextWidgets,
    }));
    if (addedId) {
      setSelectedId(addedId);
      onToast('已转为可自由拖拽/删除的「快捷按钮栏」组件');
    } else {
      onToast('已关闭固定底栏，请先腾出空位后再从「小组件库」添加按钮栏', false);
    }
  };

  const handleAddWidget = (type: WidgetType) => {
    const meta = WIDGET_META_MAP[type];
    if (meta.maxCount && activeLayout.widgets.filter((w) => w.type === type).length >= meta.maxCount) {
      onToast(`${meta.label} 每页最多只能放置 ${meta.maxCount} 个`, false);
      return;
    }
    let slot = findFreeSlot(activeLayout.widgets, meta.defaultW, meta.defaultH);
    let ww = meta.defaultW;
    let hh = meta.defaultH;
    if (!slot) {
      slot = findFreeSlot(activeLayout.widgets, meta.minW, meta.minH);
      ww = meta.minW;
      hh = meta.minH;
    }
    if (!slot) {
      onToast('画布剩余空间不足，请先缩小或移除其他组件', false);
      return;
    }
    const widget: LayoutWidget = {
      id: makeWidgetId(type),
      type,
      x: slot.x,
      y: slot.y,
      w: ww,
      h: hh,
      font_scale: 1.0,
      text: type === 'note' ? '保持专注，记得喝水' : '',
      ...(type === 'quick_actions' ? { buttons: [...DEFAULT_BOTTOM_BAR_ITEMS] } : {}),
    };
    updateActiveLayout((cur) => ({
      ...cur,
      widgets: [...cur.widgets, widget],
    }));
    setSelectedId(widget.id);
    onToast(`已添加「${meta.label}」`);
  };

  const handleRemoveWidget = (id: string) => {
    updateActiveLayout((cur) => ({
      ...cur,
      widgets: cur.widgets.filter((w) => w.id !== id),
    }));
    if (selectedId === id) setSelectedId(null);
  };

  const handleCreatePreset = () => {
    const id = makeLayoutId();
    const preset: LayoutPreset = {
      id,
      name: `新布局 ${layouts.length + 1}`,
      show_bottom_bar: false,
      bottom_bar_items: [...DEFAULT_BOTTOM_BAR_ITEMS],
      background: { ...DEFAULT_BACKGROUND },
      widgets: [
        { id: makeWidgetId('time_only'), type: 'time_only', x: 0, y: 0, w: 7, h: 3, font_scale: 1.0, text: '' },
        { id: makeWidgetId('mascot'), type: 'mascot', x: 7, y: 0, w: 5, h: 5, font_scale: 1.0, text: '' },
        { id: makeWidgetId('quick_actions'), type: 'quick_actions', x: 0, y: 5, w: 12, h: 1, font_scale: 1.0, text: '', buttons: [...DEFAULT_BOTTOM_BAR_ITEMS] },
      ],
    };
    onChangeLayouts([...layouts, preset], id);
    setSelectedId(null);
    onToast('已新建自定义布局（按钮栏可自由拖拽、调尺寸或删除）');
  };

  const handleDuplicatePreset = () => {
    const id = makeLayoutId();
    const copy: LayoutPreset = {
      id,
      name: `${activeLayout.name} 副本`.slice(0, 24),
      show_bottom_bar: activeLayout.show_bottom_bar,
      bottom_bar_items: [...barItems],
      background: { ...normalizeBackground(activeLayout.background) },
      widgets: activeLayout.widgets.map((w) => ({ ...w, id: makeWidgetId(w.type) })),
    };
    onChangeLayouts([...layouts, copy], id);
    setSelectedId(null);
    onToast('已复制当前布局');
  };

  const handleDeletePreset = () => {
    if (layouts.length <= 1) {
      onToast('至少需要保留 1 套布局预设', false);
      return;
    }
    const next = layouts.filter((l) => l.id !== activeLayout.id);
    onChangeLayouts(next, next[0].id);
    setSelectedId(null);
    onToast('已删除该布局预设');
  };

  const tryMoveOrResize = (w: LayoutWidget, nx: number, ny: number, nw: number, nh: number) => {
    const meta = WIDGET_META_MAP[w.type];
    const cw = clampNum(nw, meta.minW, GRID_COLS);
    const ch = clampNum(nh, meta.minH, GRID_ROWS);
    const cx = clampNum(nx, 0, GRID_COLS - cw);
    const cy = clampNum(ny, 0, GRID_ROWS - ch);
    if (hasCollision(activeLayout.widgets, { x: cx, y: cy, w: cw, h: ch }, w.id)) {
      onToast('该位置或尺寸与其他组件重叠', false);
      return;
    }
    updateWidget(w.id, { x: cx, y: cy, w: cw, h: ch });
  };

  const startPointerAction = (
    e: ReactPointerEvent<HTMLElement>,
    w: LayoutWidget,
    mode: 'move' | 'resize',
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedId(w.id);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    setDrag({
      id: w.id,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: w.x,
      origY: w.y,
      origW: w.w,
      origH: w.h,
      curX: w.x,
      curY: w.y,
      curW: w.w,
      curH: w.h,
      valid: true,
    });
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drag) return;
    e.stopPropagation();
    const w = activeLayout.widgets.find((item) => item.id === drag.id);
    if (!w) return;
    const meta = WIDGET_META_MAP[w.type];
    const dx = (e.clientX - drag.startClientX) / Math.max(0.2, stageScale);
    const dy = (e.clientY - drag.startClientY) / Math.max(0.2, stageScale);
    const stepX = Math.round(dx / (cellW + 10));
    const stepY = Math.round(dy / (cellH + 10));

    let nx = drag.origX;
    let ny = drag.origY;
    let nw = drag.origW;
    let nh = drag.origH;

    if (drag.mode === 'move') {
      nx = clampNum(drag.origX + stepX, 0, GRID_COLS - drag.origW);
      ny = clampNum(drag.origY + stepY, 0, GRID_ROWS - drag.origH);
    } else {
      nw = clampNum(drag.origW + stepX, meta.minW, GRID_COLS - drag.origX);
      nh = clampNum(drag.origH + stepY, meta.minH, GRID_ROWS - drag.origY);
    }
    const valid = !hasCollision(activeLayout.widgets, { x: nx, y: ny, w: nw, h: nh }, drag.id);
    if (nx !== drag.curX || ny !== drag.curY || nw !== drag.curW || nh !== drag.curH || valid !== drag.valid) {
      setDrag({ ...drag, curX: nx, curY: ny, curW: nw, curH: nh, valid });
    }
  };

  const handlePointerEnd = () => {
    if (!drag) return;
    if (
      drag.valid &&
      (drag.curX !== drag.origX ||
        drag.curY !== drag.origY ||
        drag.curW !== drag.origW ||
        drag.curH !== drag.origH)
    ) {
      updateWidget(drag.id, {
        x: drag.curX,
        y: drag.curY,
        w: drag.curW,
        h: drag.curH,
      });
    }
    setDrag(null);
  };

  const stageBg = auraPalette.screenBg;
  const stageCardBg =
    auraSurf === 'pure'
      ? 'transparent'
      : hasCustomBg
        ? textTone === 'light'
          ? `rgba(10, 16, 28, ${Math.min(0.62, bg.card_opacity * 0.68).toFixed(2)})`
          : `rgba(255, 255, 255, ${Math.min(0.72, bg.card_opacity * 0.72).toFixed(2)})`
        : auraPalette.veil;
  const stageFg = hasCustomBg ? (textTone === 'light' ? '#F8FAFC' : '#0F172A') : auraPalette.ink;
  const barBg = hasCustomBg
    ? textTone === 'light'
      ? 'rgba(10, 15, 28, 0.36)'
      : 'rgba(255, 255, 255, 0.52)'
    : 'transparent';
  const barBtnBg = hasCustomBg
    ? textTone === 'light'
      ? 'rgba(255, 255, 255, 0.16)'
      : 'rgba(255, 255, 255, 0.72)'
    : auraPalette.pill;
  const barBtnFg = hasCustomBg ? (textTone === 'light' ? '#F8FAFC' : '#0F172A') : auraPalette.ink;

  const bgLayerStyle = hasCustomBg
    ? bg.type === 'solid'
      ? { background: bg.color }
      : bg.type === 'gradient'
        ? { background: GRADIENT_MAP[bg.gradient]?.css ?? GRADIENT_PRESETS[0].css }
        : bg.type === 'image' && bg.image
          ? { backgroundImage: `url(${bg.image})`, backgroundColor: '#0A0E17', backgroundSize: 'cover', backgroundPosition: 'center' }
          : { background: GRADIENT_PRESETS[0].css }
    : null;

  const gridCells = [];
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const gr = calcWidgetRect({ x: gx, y: gy, w: 1, h: 1 }, activeLayout.show_bottom_bar);
      gridCells.push(
        <div
          key={`${gx}-${gy}`}
          style={{
            position: 'absolute',
            left: `${gr.left}px`,
            top: `${gr.top}px`,
            width: `${gr.width}px`,
            height: `${gr.height}px`,
            borderRadius: '8px',
            border: `1px dashed ${drag ? 'rgba(148,163,184,0.22)' : 'rgba(148,163,184,0.10)'}`,
            pointerEvents: 'none',
          }}
        />,
      );
    }
  }

  const ghostRect = drag
    ? calcWidgetRect({ x: drag.curX, y: drag.curY, w: drag.curW, h: drag.curH }, activeLayout.show_bottom_bar)
    : null;

  return (
    <>
      {/* Preset Bar Card */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <LayoutGrid size={16} />
            </span>
            <div>
              <h2 className="card-title">LX04 屏幕自定义布局</h2>
              <div className="card-sub">
                12×6 网格拖拽排版与右下角自由缩放 · 实时同步 800×480 音箱屏
              </div>
            </div>
          </div>
          <div className="btn-grid">
            {isCustomModeActive && (
              <span className="chip ok">
                <span className="dot dot-sm ok" /> 当前已启用
              </span>
            )}
            <GlassButton
              variant="filled"
              size="md"
              disabled={saving}
              onClick={onSaveAndPush}
              icon={<Send size={15} />}
            >
              {saving ? '推送中…' : '保存并推送到 LX04'}
            </GlassButton>
          </div>
        </div>

        <div className="preset-row" style={{ marginTop: 0, marginBottom: '12px', alignItems: 'center' }}>
          {layouts.map((l) => (
            <button
              key={l.id}
              type="button"
              className={`preset-chip ${l.id === activeLayout.id ? 'active' : ''}`}
              onClick={() => {
                onChangeLayouts(layouts, l.id);
                setSelectedId(null);
              }}
            >
              {l.name}
            </button>
          ))}
          <GlassButton variant="glass" size="sm" onClick={handleCreatePreset} icon={<Plus size={14} />}>
            新建
          </GlassButton>
          <GlassButton variant="glass" size="sm" onClick={handleDuplicatePreset} icon={<Copy size={14} />}>
            复制
          </GlassButton>
          <GlassButton variant="destructive" size="sm" onClick={handleDeletePreset} icon={<Trash2 size={14} />}>
            删除
          </GlassButton>
        </div>

        <div className="layout-toolbar">
          <div className="field" style={{ flex: 1, minWidth: '170px' }}>
            <label htmlFor="layout-preset-name">预设名称</label>
            <input
              id="layout-preset-name"
              type="text"
              className="native-input"
              value={activeLayout.name}
              onChange={(e) =>
                updateActiveLayout((cur) => ({ ...cur, name: e.target.value.slice(0, 24) }))
              }
            />
          </div>

          <div className="layout-switch-box">
            <div>
              <div className="control-label" style={{ fontSize: '13px' }}>固定底栏（旧版兼容）</div>
              <div className="control-desc">建议关闭，改用自由「快捷按钮栏」组件</div>
            </div>
            <GlassSwitch
              checked={activeLayout.show_bottom_bar}
              onChange={(checked) => updateActiveLayout((cur) => ({ ...cur, show_bottom_bar: checked }))}
              aria-label="固定底栏"
            />
          </div>

          <div className="layout-theme-seg">
            <span className="seg-box-label">画布预览主题</span>
            <GlassSegmented
              options={['浅色', '深色']}
              value={previewTheme === 'dark' ? 1 : 0}
              size="sm"
              onChange={(i) => {
                previewThemeTouchedRef.current = true;
                const next = i === 1 ? 'dark' : 'light';
                setPreviewTheme(next);
                if (hasCustomBg) {
                  updateBackground({ type: 'theme' });
                }
                if (auraMood !== 'auto') {
                  onUpdateAura({ aura_mood: 'auto' });
                }
              }}
              aria-label="画布预览主题"
            />
          </div>
        </div>

        <div className="seg-stack" style={{ marginTop: '12px' }}>
          <div className="seg-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <span className="seg-box-label">Aura 光场氛围</span>
              {hasCustomBg && (
                <span style={{ fontSize: '11px', color: 'var(--warn)', fontWeight: 600 }}>
                  当前为自定义背景（点选氛围可切回光场）
                </span>
              )}
            </div>
            <GlassSegmented
              options={AURA_MOOD_OPTIONS.map((o) => o.shortLabel)}
              value={Math.max(0, AURA_MOOD_OPTIONS.findIndex((o) => o.id === auraMood))}
              size="sm"
              onChange={(i) => {
                const nextMood = AURA_MOOD_OPTIONS[i].id;
                onUpdateAura({ aura_mood: nextMood });
                if (bg.type !== 'theme') {
                  updateBackground({ type: 'theme' });
                  onToast('已切回 Aura 光场背景（点击“保存并推送”同步到音箱）');
                }
              }}
              aria-label="Aura 光场氛围"
            />
          </div>
          <div className="seg-box">
            <span className="seg-box-label">表面质感</span>
            <GlassSegmented
              options={AURA_SURF_OPTIONS.map((o) => o.shortLabel)}
              value={Math.max(0, AURA_SURF_OPTIONS.findIndex((o) => o.id === auraSurf))}
              size="sm"
              onChange={(i) => onUpdateAura({ aura_surf: AURA_SURF_OPTIONS[i].id })}
              aria-label="表面质感"
            />
          </div>
          <div className="seg-box">
            <span className="seg-box-label">数字字形</span>
            <GlassSegmented
              options={AURA_FONT_OPTIONS.map((o) => o.label)}
              value={Math.max(0, AURA_FONT_OPTIONS.findIndex((o) => o.id === auraFont))}
              size="sm"
              onChange={(i) => onUpdateAura({ aura_font: AURA_FONT_OPTIONS[i].id })}
              aria-label="数字字形"
            />
          </div>
        </div>

        {activeLayout.show_bottom_bar && (
          <div className="bar-editor">
            <div className="bar-editor-head" style={{ flexWrap: 'wrap', gap: '8px' }}>
              <span className="seg-box-label">固定底栏按钮（2–5 个）· 或一键转为画布自由组件</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span className="card-sub tabular">{barItems.length} / 5</span>
                <GlassButton variant="glass" size="sm" onClick={convertFixedBarToWidget}>
                  转为自由组件
                </GlassButton>
              </div>
            </div>
            <div className="bar-active-row">
              {barItems.map((id, idx) => (
                <div className="bar-pill-item" key={id}>
                  <span className="bar-pill-name">{BOTTOM_BAR_META_MAP[id].label}</span>
                  <button
                    type="button"
                    className="bar-mini-btn"
                    disabled={idx === 0}
                    onClick={() => moveBarItem(idx, -1)}
                    aria-label="左移"
                  >
                    <ArrowLeft size={12} />
                  </button>
                  <button
                    type="button"
                    className="bar-mini-btn"
                    disabled={idx === barItems.length - 1}
                    onClick={() => moveBarItem(idx, 1)}
                    aria-label="右移"
                  >
                    <ArrowRight size={12} />
                  </button>
                  <button
                    type="button"
                    className="bar-mini-btn danger"
                    onClick={() => removeBarItem(id)}
                    aria-label={`移除 ${BOTTOM_BAR_META_MAP[id].label}`}
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
            <div className="preset-row" style={{ marginTop: '8px' }}>
              {BOTTOM_BAR_CATALOG.filter((b) => !barItems.includes(b.id)).map((b) => (
                <button
                  key={b.id}
                  type="button"
                  className="preset-chip"
                  onClick={() => addBarItem(b.id)}
                >
                  + {b.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Interactive 800x480 Canvas Card */}
      <section className="content-card">
        <div className="card-head" style={{ marginBottom: '10px' }}>
          <div className="card-title" style={{ fontSize: '14.5px' }}>
            800×480 实时画布（拖动移动 · 拖右下角调大小）
          </div>
          <span className="card-sub tabular">
            缩放 {Math.round(stageScale * 100)}% · 组件 {activeLayout.widgets.length} 个
          </span>
        </div>

        <div className="canvas-host" ref={hostRef}>
          <div
            className="canvas-scaler"
            style={{
              width: `${Math.round(CANVAS_W * stageScale)}px`,
              height: `${Math.round(CANVAS_H_FULL * stageScale)}px`,
            }}
          >
            <div
              className="canvas-stage"
              style={{
                width: `${CANVAS_W}px`,
                height: `${CANVAS_H_FULL}px`,
                transform: `scale(${stageScale})`,
                transformOrigin: '0 0',
                background: stageBg,
                color: stageFg,
              }}
              onPointerDown={() => setSelectedId(null)}
            >
              {/* Custom Background Layer (full 800x480 behind widgets AND bottom bar) */}
              {bgLayerStyle && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: `${CANVAS_W}px`,
                    height: `${CANVAS_H_FULL}px`,
                    pointerEvents: 'none',
                    zIndex: 0,
                    ...bgLayerStyle,
                  }}
                />
              )}
              {hasCustomBg && bg.type !== 'solid' && bg.dim > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: `${CANVAS_W}px`,
                    height: `${CANVAS_H_FULL}px`,
                    background: `rgba(0,0,0,${bg.dim})`,
                    pointerEvents: 'none',
                    zIndex: 0,
                  }}
                />
              )}

              {/* Grid guides */}
              <div style={{ position: 'absolute', left: 0, top: 0, width: `${CANVAS_W}px`, height: `${canvasH}px`, pointerEvents: 'none' }}>
                {gridCells}
              </div>

              {/* Snap Ghost */}
              {drag && ghostRect && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${ghostRect.left}px`,
                    top: `${ghostRect.top}px`,
                    width: `${ghostRect.width}px`,
                    height: `${ghostRect.height}px`,
                    borderRadius: '16px',
                    background: drag.valid ? 'rgba(0, 122, 255, 0.16)' : 'rgba(239, 68, 68, 0.22)',
                    border: drag.valid ? '2px dashed #007AFF' : '2px dashed #EF4444',
                    zIndex: 4,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* Widgets */}
              {activeLayout.widgets.map((w) => {
                const isActive = drag?.id === w.id;
                const drawSpec = isActive
                  ? { x: drag.curX, y: drag.curY, w: drag.curW, h: drag.curH }
                  : w;
                const rect = calcWidgetRect(drawSpec, activeLayout.show_bottom_bar);
                const isPlain =
                  w.type === 'clock' ||
                  w.type === 'time_only' ||
                  w.type === 'date_only' ||
                  w.type === 'mascot' ||
                  w.type === 'quick_actions';
                const isSelected = selectedId === w.id;

                return (
                  <div
                    key={w.id}
                    className={`canvas-widget ${w.type === 'mascot' ? 'canvas-widget-mascot' : ''} ${isSelected ? 'selected' : ''}`}
                    style={{
                      left: `${rect.left}px`,
                      top: `${rect.top}px`,
                      width: `${rect.width}px`,
                      height: `${rect.height}px`,
                      borderRadius: '20px',
                      padding: isPlain
                        ? '0'
                        : w.type === 'weather' && rect.height < 92 && rect.width >= 360
                          ? '6px 14px'
                          : w.type === 'mini_bar'
                            ? '6px 12px'
                            : w.type === 'note'
                              ? '6px 10px'
                              : '10px 14px',
                      background: isPlain ? 'transparent' : stageCardBg,
                      border: isSelected
                        ? '2px solid #007AFF'
                        : drag
                          ? '1px dashed rgba(148,163,184,0.22)'
                          : '0',
                      color: stageFg,
                      textShadow: hasCustomBg && isPlain && textTone === 'light' ? '0 2px 10px rgba(0,0,0,0.45)' : undefined,
                      zIndex: isActive ? 10 : isSelected ? 6 : 2,
                      opacity: isActive && !drag.valid ? 0.72 : 1,
                    }}
                    onPointerDown={(e) => startPointerAction(e, w, 'move')}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerEnd}
                    onPointerCancel={handlePointerEnd}
                  >
                    {renderWidgetPreviewContent(w, rect, dashboard, textTone, hasCustomBg, auraPalette, auraFontSpec)}

                    {/* Corner Resize Handle */}
                    <button
                      type="button"
                      className={`canvas-resize-handle ${isSelected ? 'selected' : ''}`}
                      aria-label={`调整 ${WIDGET_META_MAP[w.type].label} 大小`}
                      title="拖动调整大小"
                      onPointerDown={(e) => startPointerAction(e, w, 'resize')}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerEnd}
                      onPointerCancel={handlePointerEnd}
                    />
                  </div>
                );
              })}

              {/* Floating selection size badge (outside widget so it never overlaps titles) */}
              {selectedWidget && (() => {
                const isActive = drag?.id === selectedWidget.id;
                const spec = isActive
                  ? { x: drag.curX, y: drag.curY, w: drag.curW, h: drag.curH }
                  : selectedWidget;
                const sr = calcWidgetRect(spec, activeLayout.show_bottom_bar);
                const topPos = sr.top >= 24 ? sr.top - 22 : Math.min(CANVAS_H_FULL - 24, sr.top + sr.height + 4);
                return (
                  <div
                    className="canvas-size-badge tabular"
                    style={{ left: `${sr.left}px`, top: `${topPos}px`, zIndex: 12 }}
                  >
                    {WIDGET_META_MAP[selectedWidget.type].label} · {spec.w}×{spec.h}
                  </div>
                );
              })()}

              {/* Optional 66px Bottom Bar Preview (Aura borderless pill dock) */}
              {activeLayout.show_bottom_bar && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    bottom: 0,
                    width: '800px',
                    height: '62px',
                    padding: '4px 24px 12px 24px',
                    background: barBg,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    zIndex: 2,
                    pointerEvents: 'none',
                  }}
                >
                  {barItems.map((id) => {
                    const meta = BOTTOM_BAR_META_MAP[id];
                    const isPrimary = Boolean(meta.primary);
                    const lbl = id === 'night' ? (textTone === 'light' ? '日间' : '夜间') : meta.previewLabel;
                    return (
                      <div
                        key={id}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          height: '44px',
                          margin: '0 5px',
                          borderRadius: '999px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '15.5px',
                          fontWeight: 600,
                          background: isPrimary ? auraPalette.priBg : barBtnBg,
                          color: isPrimary ? auraPalette.priInk : barBtnFg,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {lbl}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Background Settings Card */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon warn">
              <ImageIcon size={16} />
            </span>
            <div>
              <h2 className="card-title">画布背景设置</h2>
              <div className="card-sub">按当前预设独立配置背景、压暗遮罩与卡片透明度</div>
            </div>
          </div>
          <GlassSegmented
            options={['跟随主题', '纯色', '渐变', '图片']}
            value={['theme', 'solid', 'gradient', 'image'].indexOf(bg.type)}
            size="sm"
            onChange={(i) => {
              const types: BackgroundType[] = ['theme', 'solid', 'gradient', 'image'];
              updateBackground({ type: types[i] });
            }}
            aria-label="背景类型"
          />
        </div>

        {bg.type === 'solid' && (
          <div className="bg-swatches">
            {SOLID_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`swatch-btn ${bg.color.toUpperCase() === hex.toUpperCase() ? 'active' : ''}`}
                style={{ background: hex }}
                onClick={() => updateBackground({ color: hex })}
                aria-label={`选择纯色 ${hex}`}
                title={hex}
              />
            ))}
            <label className="swatch-picker">
              <input
                type="color"
                value={bg.color}
                onChange={(e) => updateBackground({ color: e.target.value })}
                aria-label="自定义背景颜色"
              />
              <span className="tabular">{bg.color.toUpperCase()}</span>
            </label>
          </div>
        )}

        {bg.type === 'gradient' && (
          <div className="grad-grid">
            {GRADIENT_PRESETS.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`grad-btn ${bg.gradient === g.id ? 'active' : ''}`}
                style={{ background: g.css, color: g.tone === 'dark' ? '#111827' : '#FFFFFF' }}
                onClick={() => updateBackground({ gradient: g.id })}
              >
                {g.label}
              </button>
            ))}
          </div>
        )}

        {bg.type === 'image' && (
          <div className="control-group">
            <div className="btn-grid" style={{ alignItems: 'center' }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                style={{ display: 'none' }}
                onChange={(e) => void handleUploadBgFile(e)}
              />
              <GlassButton
                variant="filled"
                size="sm"
                disabled={uploadingBg}
                onClick={() => fileInputRef.current?.click()}
                icon={<Upload size={15} />}
              >
                {uploadingBg ? '裁剪上传中…' : '上传并裁剪为 800×480'}
              </GlassButton>
              <span className="card-sub">本地离线存储在服务端，自动按 5:3 居中裁剪</span>
            </div>

            {bgItems.length > 0 && (
              <div className="bg-gallery">
                {bgItems.map((it) => (
                  <div
                    key={it.name}
                    className={`bg-thumb ${bg.image === it.url ? 'active' : ''}`}
                    style={{ backgroundImage: `url(${it.url})` }}
                    onClick={() => updateBackground({ type: 'image', image: it.url })}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        updateBackground({ type: 'image', image: it.url });
                      }
                    }}
                    aria-label={`使用背景 ${it.name}`}
                  >
                    <button
                      type="button"
                      className="bg-thumb-del"
                      aria-label={`删除 ${it.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteBgItem(it.name, it.url);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!hasCustomBg && auraSurf === 'pure' && (
          <div className="control-desc" style={{ marginTop: '4px' }}>
            当前为「纯无界融底」模式，小组件将无边框直接融入 Aura 光场背景中。
          </div>
        )}

        {hasCustomBg && (
          <div className="bg-controls-grid">
            <div className="seg-box">
              <span className="seg-box-label">文字配色</span>
              <GlassSegmented
                options={['自动', '浅色字', '深色字']}
                value={['auto', 'light', 'dark'].indexOf(bg.text_tone)}
                size="sm"
                onChange={(i) => {
                  const tones: BackgroundTextTone[] = ['auto', 'light', 'dark'];
                  updateBackground({ text_tone: tones[i] });
                }}
                aria-label="文字配色"
              />
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">背景压暗遮罩</span>
                <span className="slider-val tabular">{Math.round(bg.dim * 100)}%</span>
              </div>
              <GlassSlider
                min={0}
                max={0.75}
                step={0.05}
                value={bg.dim}
                onChange={(val) => updateBackground({ dim: Number(val.toFixed(2)) })}
                aria-label="背景压暗遮罩"
              />
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">卡片不透明度</span>
                <span className="slider-val tabular">{Math.round(bg.card_opacity * 100)}%</span>
              </div>
              <GlassSlider
                min={0.35}
                max={1}
                step={0.05}
                value={bg.card_opacity}
                onChange={(val) => {
                  updateBackground({ card_opacity: Number(val.toFixed(2)) });
                  if (auraSurf === 'pure') {
                    onUpdateAura({ aura_surf: 'veil' });
                    onToast('已切换为「极淡雾面」以显示卡片底色');
                  }
                }}
                aria-label="卡片不透明度"
              />
            </div>
          </div>
        )}
      </section>

      <div className="split-2">
        {/* Selected Widget Inspector */}
        <section className="content-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">
                {selectedWidget ? `选中：${WIDGET_META_MAP[selectedWidget.type].label}` : '组件尺寸与属性'}
              </h2>
              <div className="card-sub">
                {selectedWidget
                  ? `网格位置 (${selectedWidget.x}, ${selectedWidget.y}) · 尺寸 ${selectedWidget.w}×${selectedWidget.h}`
                  : '在上方画布点击任意组件即可精确调尺寸与字号'}
              </div>
            </div>
            {selectedWidget && (
              <GlassButton
                variant="destructive"
                size="sm"
                onClick={() => handleRemoveWidget(selectedWidget.id)}
                icon={<Trash2 size={14} />}
              >
                移除
              </GlassButton>
            )}
          </div>

          {!selectedWidget ? (
            <div className="empty-state" style={{ padding: '20px 10px' }}>
              点选任意组件后，可在此精准调节宽度 W、高度 H、位置及字号缩放。
            </div>
          ) : (
            <div className="control-group">
              <div className="tile-grid-2">
                <div className="solid-tile">
                  <div className="tile-k">
                    <span>宽度 W（格）</span>
                    <span className="tabular">{selectedWidget.w} / {GRID_COLS}</span>
                  </div>
                  <div className="stepper-row">
                    <GlassButton
                      variant="glass"
                      size="sm"
                      disabled={selectedWidget.w <= WIDGET_META_MAP[selectedWidget.type].minW}
                      onClick={() =>
                        tryMoveOrResize(
                          selectedWidget,
                          selectedWidget.x,
                          selectedWidget.y,
                          selectedWidget.w - 1,
                          selectedWidget.h,
                        )
                      }
                      icon={<Minus size={14} />}
                      aria-label="减小宽度"
                    />
                    <span className="stepper-val tabular">{selectedWidget.w}</span>
                    <GlassButton
                      variant="glass"
                      size="sm"
                      disabled={selectedWidget.x + selectedWidget.w >= GRID_COLS}
                      onClick={() =>
                        tryMoveOrResize(
                          selectedWidget,
                          selectedWidget.x,
                          selectedWidget.y,
                          selectedWidget.w + 1,
                          selectedWidget.h,
                        )
                      }
                      icon={<Plus size={14} />}
                      aria-label="增大宽度"
                    />
                  </div>
                </div>

                <div className="solid-tile">
                  <div className="tile-k">
                    <span>高度 H（格）</span>
                    <span className="tabular">{selectedWidget.h} / {GRID_ROWS}</span>
                  </div>
                  <div className="stepper-row">
                    <GlassButton
                      variant="glass"
                      size="sm"
                      disabled={selectedWidget.h <= WIDGET_META_MAP[selectedWidget.type].minH}
                      onClick={() =>
                        tryMoveOrResize(
                          selectedWidget,
                          selectedWidget.x,
                          selectedWidget.y,
                          selectedWidget.w,
                          selectedWidget.h - 1,
                        )
                      }
                      icon={<Minus size={14} />}
                      aria-label="减小高度"
                    />
                    <span className="stepper-val tabular">{selectedWidget.h}</span>
                    <GlassButton
                      variant="glass"
                      size="sm"
                      disabled={selectedWidget.y + selectedWidget.h >= GRID_ROWS}
                      onClick={() =>
                        tryMoveOrResize(
                          selectedWidget,
                          selectedWidget.x,
                          selectedWidget.y,
                          selectedWidget.w,
                          selectedWidget.h + 1,
                        )
                      }
                      icon={<Plus size={14} />}
                      aria-label="增大高度"
                    />
                  </div>
                </div>
              </div>

              <div className="control-row">
                <div>
                  <div className="control-label">微调位置</div>
                  <div className="control-desc tabular">X={selectedWidget.x}, Y={selectedWidget.y}</div>
                </div>
                <div className="btn-grid">
                  <GlassButton
                    variant="glass"
                    size="sm"
                    onClick={() => tryMoveOrResize(selectedWidget, selectedWidget.x - 1, selectedWidget.y, selectedWidget.w, selectedWidget.h)}
                    icon={<ArrowLeft size={14} />}
                    aria-label="左移"
                  />
                  <GlassButton
                    variant="glass"
                    size="sm"
                    onClick={() => tryMoveOrResize(selectedWidget, selectedWidget.x + 1, selectedWidget.y, selectedWidget.w, selectedWidget.h)}
                    icon={<ArrowRight size={14} />}
                    aria-label="右移"
                  />
                  <GlassButton
                    variant="glass"
                    size="sm"
                    onClick={() => tryMoveOrResize(selectedWidget, selectedWidget.x, selectedWidget.y - 1, selectedWidget.w, selectedWidget.h)}
                    icon={<ArrowUp size={14} />}
                    aria-label="上移"
                  />
                  <GlassButton
                    variant="glass"
                    size="sm"
                    onClick={() => tryMoveOrResize(selectedWidget, selectedWidget.x, selectedWidget.y + 1, selectedWidget.w, selectedWidget.h)}
                    icon={<ArrowDown size={14} />}
                    aria-label="下移"
                  />
                </div>
              </div>

              <div className="slider-block">
                <div className="slider-head">
                  <span className="control-label">字号缩放</span>
                  <span className="slider-val tabular">{Math.round((selectedWidget.font_scale || 1) * 100)}%</span>
                </div>
                <GlassSlider
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={selectedWidget.font_scale || 1.0}
                  onChange={(val) => updateWidget(selectedWidget.id, { font_scale: Number(val.toFixed(2)) })}
                  aria-label="字号缩放"
                />
              </div>

              {selectedWidget.type === 'note' && (
                <div className="field">
                  <label htmlFor="cw-note-input">自定义文字内容</label>
                  <input
                    id="cw-note-input"
                    type="text"
                    className="native-input"
                    value={selectedWidget.text}
                    onChange={(e) => updateWidget(selectedWidget.id, { text: e.target.value.slice(0, 120) })}
                    placeholder="输入提醒、座右铭或今日待办"
                  />
                </div>
              )}

              {selectedWidget.type === 'quick_actions' && (() => {
                const wBtns = normalizeWidgetButtons(selectedWidget.buttons);
                return (
                  <div className="bar-editor" style={{ marginTop: 0 }}>
                    <div className="bar-editor-head">
                      <span className="seg-box-label">按钮栏内容（1–5 个，拖成竖条自动竖排）</span>
                      <span className="card-sub tabular">{wBtns.length} / 5</span>
                    </div>
                    <div className="bar-active-row">
                      {wBtns.map((bid, idx) => (
                        <div className="bar-pill-item" key={bid}>
                          <span className="bar-pill-name">{BOTTOM_BAR_META_MAP[bid].label}</span>
                          <button
                            type="button"
                            className="bar-mini-btn"
                            disabled={idx === 0}
                            onClick={() => moveWidgetButton(selectedWidget, idx, -1)}
                            aria-label="左移"
                          >
                            <ArrowLeft size={12} />
                          </button>
                          <button
                            type="button"
                            className="bar-mini-btn"
                            disabled={idx === wBtns.length - 1}
                            onClick={() => moveWidgetButton(selectedWidget, idx, 1)}
                            aria-label="右移"
                          >
                            <ArrowRight size={12} />
                          </button>
                          <button
                            type="button"
                            className="bar-mini-btn danger"
                            onClick={() => removeWidgetButton(selectedWidget, bid)}
                            aria-label={`移除 ${BOTTOM_BAR_META_MAP[bid].label}`}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="preset-row" style={{ marginTop: '8px' }}>
                      {BOTTOM_BAR_CATALOG.filter((b) => !wBtns.includes(b.id)).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          className="preset-chip"
                          onClick={() => addWidgetButton(selectedWidget, b.id)}
                        >
                          + {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </section>

        {/* Widget Palette */}
        <section className="content-card">
          <div className="card-head">
            <div>
              <h2 className="card-title">小组件库</h2>
              <div className="card-sub">点击添加至画布空位（受单解码器限制，助手形象限 1 个）</div>
            </div>
          </div>

          <div className="palette-grid">
            {WIDGET_CATALOG.map((meta) => {
              const disabled = Boolean(meta.maxCount && meta.type === 'mascot' && mascotCount >= meta.maxCount);
              return (
                <div className="solid-tile palette-tile" key={meta.type}>
                  <div className="palette-head">
                    <span className="control-label" style={{ fontSize: '13.5px' }}>{meta.label}</span>
                    <span className="card-sub tabular">{meta.defaultW}×{meta.defaultH}</span>
                  </div>
                  <div className="control-desc" style={{ marginBottom: '10px' }}>{meta.desc}</div>
                  <GlassButton
                    variant="glass"
                    size="sm"
                    disabled={disabled}
                    onClick={() => handleAddWidget(meta.type)}
                    icon={<Plus size={14} />}
                  >
                    {disabled ? '已放置' : '添加'}
                  </GlassButton>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
}
