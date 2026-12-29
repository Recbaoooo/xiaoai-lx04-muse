import { useCallback, useEffect, useState } from 'react';
import { GlassButton, GlassSegmented } from '@zakisheriff/liquid-glass';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudSun,
  Cpu,
  MessageSquare,
  Mic,
  MonitorSmartphone,
  Newspaper,
  Play,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Square,
  Volume2,
  Wifi,
} from 'lucide-react';
import { AURA_FONT_OPTIONS, AURA_MOOD_OPTIONS, AURA_SURF_OPTIONS } from '../layoutUtils';
import type {
  AuraFont,
  AuraMood,
  AuraSurf,
  BriefingItem,
  BriefingSlot,
  DashboardData,
  DisplayMode,
  Lx04Action,
  MascotState,
  ThemeMode,
} from '../types';

interface OverviewTabProps {
  dashboard: DashboardData | null;
  onTriggerVoice: () => void;
  onAction: (action: Lx04Action) => void;
  onDisplayMode: (mode: DisplayMode) => void;
  onThemeMode: (mode: ThemeMode) => void;
  onAuraChange: (patch: { aura_mood?: AuraMood; aura_surf?: AuraSurf; aura_font?: AuraFont }) => void;
  onPreviewState: (state: MascotState) => void;
  onAskMuse: (text: string) => Promise<boolean>;
  onOpenVoiceTab: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const DISPLAY_OPTIONS: DisplayMode[] = ['desk', 'living', 'custom'];
const THEME_OPTIONS: ThemeMode[] = ['auto', 'light', 'dark'];
const STATE_OPTIONS: MascotState[] = ['idle', 'listening', 'thinking', 'done'];

function meterTone(pct: number): string {
  if (pct >= 85) return 'danger';
  if (pct >= 65) return 'warn';
  return 'ok';
}

export function OverviewTab({
  dashboard,
  onTriggerVoice,
  onAction,
  onDisplayMode,
  onThemeMode,
  onAuraChange,
  onPreviewState,
  onAskMuse,
  onOpenVoiceTab,
  onToast,
}: OverviewTabProps) {
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [briefings, setBriefings] = useState<Record<string, BriefingItem>>({});
  const [briefingsLoading, setBriefingsLoading] = useState(false);
  const [expandedSlot, setExpandedSlot] = useState('');

  const loadBriefings = useCallback(() => {
    setBriefingsLoading(true);
    fetch('/api/briefings')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.items) setBriefings(d.items);
      })
      .catch(() => {})
      .finally(() => setBriefingsLoading(false));
  }, []);

  useEffect(() => {
    loadBriefings();
  }, [loadBriefings]);

  useEffect(() => {
    const anyPending = Object.values(briefings).some((item) => item && !item.audio_ready);
    if (!anyPending) return;
    const timer = window.setInterval(loadBriefings, 5000);
    return () => window.clearInterval(timer);
  }, [briefings, loadBriefings]);

  const vb = dashboard?.voice_bridge;
  const displayIdx = Math.max(0, DISPLAY_OPTIONS.indexOf(dashboard?.display_mode ?? 'desk'));
  const themeIdx = Math.max(0, THEME_OPTIONS.indexOf(dashboard?.theme.mode ?? 'auto'));
  const curAuraMood: AuraMood = dashboard?.aura?.mood ?? 'auto';
  const curAuraSurf: AuraSurf = dashboard?.aura?.surf ?? 'pure';
  const curAuraFont: AuraFont = dashboard?.aura?.font ?? 'thin';
  const auraMoodIdx = Math.max(0, AURA_MOOD_OPTIONS.findIndex((o) => o.id === curAuraMood));
  const auraSurfIdx = Math.max(0, AURA_SURF_OPTIONS.findIndex((o) => o.id === curAuraSurf));
  const auraFontIdx = Math.max(0, AURA_FONT_OPTIONS.findIndex((o) => o.id === curAuraFont));
  const auraMoodLabel = AURA_MOOD_OPTIONS[auraMoodIdx]?.shortLabel ?? '自动';
  const auraSurfLabel = AURA_SURF_OPTIONS[auraSurfIdx]?.shortLabel ?? '纯无界';
  const rawState = dashboard?.muse.state ?? 'idle';
  const stateIdx = STATE_OPTIONS.indexOf(rawState === 'speaking' ? 'done' : rawState);
  const safeStateIdx = stateIdx >= 0 ? stateIdx : 0;

  const cpuPct = dashboard?.homelab.cpu_pct ?? 0;
  const memPct = dashboard?.homelab.mem_pct ?? 0;

  const handleAsk = async (textOverride?: string) => {
    const q = (textOverride ?? question).trim();
    if (!q || sending) return;
    setSending(true);
    try {
      const ok = await onAskMuse(q);
      if (ok && !textOverride) {
        setQuestion('');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* Hero + Live Telemetry (SOLID Content Layer) */}
      <section className="content-card">
        <div className="hero-top">
          <div className="hero-clock-wrap">
            <div className="hero-time tabular">{dashboard?.time ?? '--:--'}</div>
            <div className="hero-date-col">
              <div className="hero-date">
                {dashboard ? `${dashboard.date} · ${dashboard.weekday}` : '正在同步时间…'}
              </div>
              <div className="hero-lunar">
                {dashboard?.lunar ? `农历 ${dashboard.lunar}` : 'Homelab Server'}
              </div>
            </div>
          </div>

          <div className="hero-weather-wrap">
            <div className="weather-badge">
              <CloudSun size={24} color="var(--accent)" />
              <span className="weather-temp tabular">
                {dashboard?.weather.temp ?? '--'}°
              </span>
              <div className="weather-meta">
                <strong>
                  {dashboard?.weather.city ?? '--'} · {dashboard?.weather.condition ?? '--'}
                </strong>
                <span className="tabular">
                  {dashboard?.weather.low ?? '--'}° / {dashboard?.weather.high ?? '--'}° · {dashboard?.weather.aqi_label ?? '空气--'}
                </span>
              </div>
            </div>
            <span className={`chip ${dashboard?.display_mode === 'living' || dashboard?.display_mode === 'custom' ? 'accent' : ''}`}>
              {dashboard?.display_mode === 'living'
                ? '客厅模式'
                : dashboard?.display_mode === 'custom'
                  ? `自定义 · ${dashboard.active_layout?.name ?? ''}`
                  : '桌搭模式'}
            </span>
            <span className="chip">
              {dashboard?.theme.effective === 'dark' ? '夜间深色' : '日间浅色'}
            </span>
            <span className="chip">
              Aura · {auraMoodLabel} · {auraSurfLabel}
            </span>
          </div>
        </div>

        <div className="tile-grid-4">
          <div className="solid-tile">
            <div className="tile-k">
              <span>网络与设备</span>
              <Wifi size={15} />
            </div>
            <div className="tile-v tabular">
              {dashboard?.network.latency_ms != null ? `${dashboard.network.latency_ms} ms` : '-- ms'}
            </div>
            <div className="tile-meta tabular">
              {dashboard?.network.devices ?? 0} 台在线 · {dashboard?.network.router_ok ? '软路由正常' : '软路由异常'}
            </div>
          </div>

          <div className="solid-tile">
            <div className="tile-k">
              <span>实时网速</span>
              <Activity size={15} />
            </div>
            <div className="tile-v tabular" style={{ fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                <ArrowDown size={14} color="var(--ok)" />
                {dashboard?.network.down_val ?? '0'}
                <small style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {dashboard?.network.down_unit ?? 'K/s'}
                </small>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                <ArrowUp size={14} color="var(--accent)" />
                {dashboard?.network.up_val ?? '0'}
                <small style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {dashboard?.network.up_unit ?? 'K/s'}
                </small>
              </span>
            </div>
            <div className="tile-meta tabular">
              WAN {dashboard?.network.wan_ip ?? '--'}
            </div>
          </div>

          <div className="solid-tile">
            <div className="tile-k">
              <span>Homelab 资源</span>
              <Cpu size={15} />
            </div>
            <div className="tile-v tabular">
              CPU {cpuPct}% · 内存 {memPct}%
            </div>
            <div className="meter-bar" aria-label={`内存占用 ${memPct}%`}>
              <div className={`meter-fill ${meterTone(memPct)}`} style={{ width: `${Math.min(100, Math.max(2, memPct))}%` }} />
            </div>
          </div>

          <div className="solid-tile">
            <div className="tile-k">
              <span>语音监听</span>
              <Mic size={15} />
            </div>
            <div className="tile-v" style={{ fontSize: '17px' }}>
              {vb?.connected
                ? vb.state === 'calling'
                  ? '实时通话中'
                  : vb.kws_ready
                    ? '双语 KWS 就绪'
                    : '监听中'
                : '麦克风未连接'}
            </div>
            <div className="tile-meta tabular">
              RMS {Math.round(vb?.raw_rms ?? 0)} · Meta {(vb?.meta_peak_score ?? 0).toFixed(2)}
              {vb?.last_keyword ? ` · ${vb.last_keyword}` : ''}
            </div>
          </div>
        </div>
      </section>

      {/* Prominent Briefings Quick Card */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <Newspaper size={16} />
            </span>
            <div>
              <h2 className="card-title">晨报 / 晚报简报</h2>
              <div className="card-sub">Muse 静默推送后秒开播报 · 优先拉取 Muse 原声</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <GlassButton
              variant="clear"
              size="sm"
              disabled={briefingsLoading}
              onClick={loadBriefings}
              icon={<RefreshCw size={13} />}
            >
              刷新
            </GlassButton>
            <GlassButton variant="glass" size="sm" onClick={onOpenVoiceTab}>
              去管理 / 手动写入
            </GlassButton>
          </div>
        </div>

        <div className="tile-grid-3">
          {([
            { slot: 'morning' as BriefingSlot, label: '晨报' },
            { slot: 'evening' as BriefingSlot, label: '晚报' },
            { slot: 'custom' as BriefingSlot, label: '自定义' },
          ]).map(({ slot, label }) => {
            const item = briefings[slot];
            const isExpanded = expandedSlot === slot;
            const sourceChip = !item ? (
              <span className="chip">未缓存</span>
            ) : !item.audio_ready ? (
              <span className="chip warn">合成中…</span>
            ) : item.audio_source === 'muse_tts' ? (
              <span className="chip ok">Muse 原声</span>
            ) : (
              <span className="chip">Edge TTS</span>
            );
            return (
              <div key={slot} className="solid-tile" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="control-label" style={{ fontSize: '13.5px' }}>{item?.title || label}</div>
                    <div className="control-desc">
                      {item ? `更新于 ${item.saved_at_str || '--'}` : '尚未收到推送'}
                    </div>
                  </div>
                  {sourceChip}
                </div>

                {item && isExpanded && (
                  <div
                    style={{
                      fontSize: '12.5px',
                      lineHeight: 1.55,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      maxHeight: '140px',
                      overflowY: 'auto',
                      padding: '8px 10px',
                      borderRadius: '10px',
                      background: 'var(--surface-hover)',
                    }}
                  >
                    {item.text || '（无正文）'}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: 'auto' }}>
                  <GlassButton
                    variant="glass"
                    size="sm"
                    disabled={!item}
                    onClick={() => {
                      fetch('/api/briefing/play', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ slot }),
                      })
                        .then((r) => r.json())
                        .then((d) => onToast(d?.ok ? `已在音箱播报${item?.title || label}` : '播报失败', Boolean(d?.ok)))
                        .catch(() => onToast('请求失败', false));
                    }}
                    icon={<Play size={13} />}
                  >
                    播报
                  </GlassButton>
                  <GlassButton
                    variant="clear"
                    size="sm"
                    disabled={!item}
                    onClick={() => setExpandedSlot(isExpanded ? '' : slot)}
                    icon={isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  >
                    {isExpanded ? '收起' : '全文'}
                  </GlassButton>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="split-2">
        {/* Remote Controls */}
        <section className="content-card">
          <div className="card-head">
            <div className="card-title-group">
              <span className="card-icon">
                <SlidersHorizontal size={16} />
              </span>
              <div>
                <h2 className="card-title">设备遥控与显示</h2>
                <div className="card-sub">实时下发至 XiaoAI LX04 屏显与音频桥</div>
              </div>
            </div>
            <span className={`chip ${dashboard?.lx04_online ? 'ok' : 'danger'}`}>
              <span className={`dot dot-sm ${dashboard?.lx04_online ? 'ok' : 'bad'}`} />
              {dashboard?.lx04_online
                ? `心跳 ${dashboard.lx04_last_seen_sec ?? 0}s`
                : '离线'}
            </span>
          </div>

          <div className="btn-grid">
            <GlassButton
              variant="filled"
              size="md"
              onClick={onTriggerVoice}
              icon={<Mic size={16} />}
            >
              语音唤醒 {dashboard?.muse.name || 'Muse'}
            </GlassButton>
            <GlassButton
              variant="glass"
              size="md"
              onClick={() => onAction('show_panel')}
              icon={<MonitorSmartphone size={16} />}
            >
              显示面板
            </GlassButton>
            <GlassButton
              variant="glass"
              size="md"
              onClick={() => onAction('open_clock')}
              icon={<Clock size={16} />}
            >
              原厂时钟
            </GlassButton>
            <GlassButton
              variant="glass"
              size="md"
              onClick={() => onAction('reload')}
              icon={<RefreshCw size={16} />}
            >
              刷新 LX04
            </GlassButton>
            <GlassButton
              variant="glass"
              size="md"
              onClick={() => onAction('test_tts')}
              icon={<Volume2 size={16} />}
            >
              试播提示音
            </GlassButton>
            <GlassButton
              variant="destructive"
              size="md"
              onClick={() => onAction('stop_audio')}
              icon={<Square size={15} />}
            >
              停止播报
            </GlassButton>
          </div>

          <div className="seg-stack">
            <div className="seg-box">
              <span className="seg-box-label">显示模式</span>
              <GlassSegmented
                options={['桌搭', '客厅', '自定义']}
                value={displayIdx}
                size="sm"
                onChange={(i) => onDisplayMode(DISPLAY_OPTIONS[i])}
                aria-label="显示模式"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">面板昼夜主题</span>
              <GlassSegmented
                options={['自动', '浅色', '深色']}
                value={themeIdx}
                size="sm"
                onChange={(i) => onThemeMode(THEME_OPTIONS[i])}
                aria-label="面板昼夜主题"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">光场氛围</span>
              <GlassSegmented
                options={AURA_MOOD_OPTIONS.map((o) => o.shortLabel)}
                value={auraMoodIdx}
                size="sm"
                onChange={(i) => onAuraChange({ aura_mood: AURA_MOOD_OPTIONS[i].id })}
                aria-label="光场氛围"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">表面质感</span>
              <GlassSegmented
                options={AURA_SURF_OPTIONS.map((o) => o.shortLabel)}
                value={auraSurfIdx}
                size="sm"
                onChange={(i) => onAuraChange({ aura_surf: AURA_SURF_OPTIONS[i].id })}
                aria-label="表面质感"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">数字字形</span>
              <GlassSegmented
                options={AURA_FONT_OPTIONS.map((o) => o.label)}
                value={auraFontIdx}
                size="sm"
                onChange={(i) => onAuraChange({ aura_font: AURA_FONT_OPTIONS[i].id })}
                aria-label="数字字形"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">形象动效预览</span>
              <GlassSegmented
                options={['待机', '聆听', '思考', '完成']}
                value={safeStateIdx}
                size="sm"
                onChange={(i) => onPreviewState(STATE_OPTIONS[i])}
                aria-label="形象动效预览"
              />
            </div>
          </div>
        </section>

        {/* Ask Muse */}
        <section className="content-card">
          <div className="card-head">
            <div className="card-title-group">
              <span className="card-icon ok">
                <MessageSquare size={16} />
              </span>
              <div>
                <h2 className="card-title">向 {dashboard?.muse.name || 'Muse'} 提问</h2>
                <div className="card-sub">同步上屏 LX04 并使用 edge-tts 播报</div>
              </div>
            </div>
            {dashboard?.muse.busy && <span className="chip accent">思考中</span>}
          </div>

          <textarea
            className="native-textarea"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={`输入问题，例如：${dashboard?.city || '北京'}今天晚上冷不冷，出门需要戴手套吗？`}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                void handleAsk();
              }
            }}
          />

          <div className="preset-row">
            <button
              type="button"
              className="preset-chip"
              onClick={() => void handleAsk('用一句话跟我打个招呼')}
            >
              测试打招呼
            </button>
            <button
              type="button"
              className="preset-chip"
              onClick={() => void handleAsk(`${dashboard?.city || '北京'}今天晚上冷不冷？`)}
            >
              今晚天气
            </button>
            <button
              type="button"
              className="preset-chip"
              onClick={() => void handleAsk('给我一句简短的晚间提醒')}
            >
              晚间提醒
            </button>
          </div>

          <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <span className="card-sub">Ctrl / ⌘ + Enter 快捷发送</span>
            <GlassButton
              variant="filled"
              size="md"
              disabled={sending || !question.trim()}
              onClick={() => void handleAsk()}
              icon={<Send size={15} />}
            >
              {sending ? '发送中…' : `发送给 ${dashboard?.muse.name || 'Muse'}`}
            </GlassButton>
          </div>

          {(dashboard?.muse.busy || dashboard?.muse.reply) && (
            <div className={`status-banner ${dashboard?.muse.busy ? 'busy' : ''}`}>
              {dashboard?.muse.busy
                ? `${dashboard?.muse.name || 'Muse'} 正在思考：${dashboard.muse.prompt}`
                : `最新回复：${dashboard.muse.reply}`}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
