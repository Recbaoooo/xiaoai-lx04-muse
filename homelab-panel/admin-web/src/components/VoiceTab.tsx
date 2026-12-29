import { useCallback, useEffect, useRef, useState } from 'react';
import { GlassButton, GlassSegmented, GlassSlider, GlassSwitch } from '@zakisheriff/liquid-glass';
import { ChevronDown, ChevronUp, Copy, MessageCircle, Mic, Play, Plus, PlusCircle, RefreshCw, ShieldCheck, Square, Trash2, Volume2 } from 'lucide-react';
import { previewTts } from '../api';
import { generateUuidV4, type BriefingItem, type BriefingSlot, type DashboardData, type PanelConfig, type WakeSensitivity } from '../types';

interface VoiceTabProps {
  dashboard: DashboardData | null;
  config: PanelConfig;
  onUpdateVoice: (patch: Partial<PanelConfig['voice']>) => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const SENS_OPTIONS: WakeSensitivity[] = ['low', 'default', 'high'];
const SENS_LABELS = ['low 低误唤醒', 'default 均衡', 'high 高灵敏'];

export function VoiceTab({ dashboard, config, onUpdateVoice, onToast }: VoiceTabProps) {
  const vb = dashboard?.voice_bridge;
  const v = config.voice;
  const mascotName = config.mascot.name || dashboard?.muse.name || 'Muse';
  const sensIdx = Math.max(0, SENS_OPTIONS.indexOf(v.wake_sensitivity));

  const [newKwLabel, setNewKwLabel] = useState('');
  const [newKwPinyin, setNewKwPinyin] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [briefings, setBriefings] = useState<Record<string, BriefingItem>>({});
  const [briefingsLoading, setBriefingsLoading] = useState(false);
  const [expandedSlot, setExpandedSlot] = useState<string>('');
  const [showManualBriefing, setShowManualBriefing] = useState(false);
  const [manualSlot, setManualSlot] = useState<BriefingSlot>('morning');
  const [manualTitle, setManualTitle] = useState('');
  const [manualText, setManualText] = useState('');
  const [manualSpeak, setManualSpeak] = useState(false);
  const [manualSaving, setManualSaving] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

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
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [loadBriefings]);

  useEffect(() => {
    const anyPending = Object.values(briefings).some((item) => item && !item.audio_ready);
    if (!anyPending) return;
    const timer = window.setInterval(loadBriefings, 4000);
    return () => window.clearInterval(timer);
  }, [briefings, loadBriefings]);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPreviewPlaying(false);
  };

  const handlePreviewTts = async () => {
    if (previewPlaying) {
      stopPreview();
      return;
    }
    setPreviewLoading(true);
    try {
      const res = await previewTts(v.tts_voice, v.tts_rate);
      if (!res.ok || !res.url) {
        onToast('试听合成失败，请稍后重试', false);
        return;
      }
      stopPreview();
      const audio = new Audio(res.url);
      audioRef.current = audio;
      audio.onended = () => setPreviewPlaying(false);
      audio.onerror = () => {
        setPreviewPlaying(false);
        onToast('浏览器播放失败', false);
      };
      setPreviewPlaying(true);
      await audio.play();
    } catch {
      setPreviewPlaying(false);
      onToast('试听失败，请检查网络或浏览器音频权限', false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const rmsPct = Math.min(100, Math.round(((vb?.raw_rms ?? 0) / 1800) * 100));
  const boostedPct = Math.min(100, Math.round(((vb?.boosted_rms ?? 0) / 6000) * 100));
  const metaPct = Math.min(100, Math.round((vb?.meta_peak_score ?? 0) * 100));

  const handleNewThread = () => {
    const id = generateUuidV4();
    onUpdateVoice({ thread_id: id });
    onToast('已生成新旁聊 UUID，点击下方“保存并生效”应用');
  };

  const handleCopyThread = async () => {
    try {
      await navigator.clipboard.writeText(v.thread_id || '');
      onToast('已复制旁聊 Thread ID');
    } catch {
      onToast('浏览器限制剪贴板，请手动复制', false);
    }
  };

  return (
    <>
      {/* Live Acoustics & KWS Card */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <Mic size={16} />
            </span>
            <div>
              <h2 className="card-title">实时声学与双语唤醒词</h2>
              <div className="card-sub">
                {vb?.connected
                  ? `已连接 · ${vb.state === 'calling' ? '实时通话中' : '监听中'} · 累计唤醒 ${vb.wakes} 次`
                  : '麦克风桥未连接'}
              </div>
            </div>
          </div>
          <span
            className={`chip ${vb?.kws_ready ? 'ok' : 'warn'}`}
            title={!vb?.kws_ready && vb?.kws_reason ? `原因：${vb.kws_reason}` : undefined}
          >
            {vb?.kws_ready
              ? 'KWS 模型就绪'
              : `KWS 未就绪${
                  vb?.kws_reason === 'models_missing'
                    ? '（未下载模型）'
                    : vb?.kws_reason === 'sherpa_onnx_not_installed'
                      ? '（未安装 sherpa-onnx）'
                      : vb?.kws_reason === 'disabled'
                        ? '（纯面板模式未启用）'
                        : vb?.kws_reason === 'models_incomplete'
                          ? '（模型文件不完整）'
                          : vb?.kws_reason
                            ? `（${vb.kws_reason}）`
                            : ''
                }`}
          </span>
        </div>

        <div className="tile-grid-3">
          <div className="solid-tile">
            <div className="tile-k">
              <span>原始 RMS</span>
              <span className="tabular">{Math.round(vb?.raw_rms ?? 0)}</span>
            </div>
            <div className="meter-bar">
              <div className="meter-fill ok" style={{ width: `${Math.max(2, rmsPct)}%` }} />
            </div>
            <div className="tile-meta">硬件 3ch 平均底噪 / 人声电平</div>
          </div>

          <div className="solid-tile">
            <div className="tile-k">
              <span>增益后 RMS</span>
              <span className="tabular">{Math.round(vb?.boosted_rms ?? 0)}</span>
            </div>
            <div className="meter-bar">
              <div className="meter-fill" style={{ width: `${Math.max(2, boostedPct)}%` }} />
            </div>
            <div className="tile-meta tabular">当前软件增益 {v.mic_gain.toFixed(1)}×</div>
          </div>

          <div className="solid-tile">
            <div className="tile-k">
              <span>Meta 峰值分数</span>
              <span className="tabular">{(vb?.meta_peak_score ?? 0).toFixed(2)}</span>
            </div>
            <div className="meter-bar">
              <div className="meter-fill warn" style={{ width: `${Math.max(2, metaPct)}%` }} />
            </div>
            <div className="tile-meta">
              最近命中：{vb?.last_keyword || '暂无'}
            </div>
          </div>
        </div>

        <div className="kw-list" aria-label="生效的双语唤醒词">
          {(vb?.kws_keywords?.length ? vb.kws_keywords : ['嘿缪斯', '嗨缪斯', '你好缪斯', '哈喽缪斯', 'Hey Muse', 'Hi Muse', 'OK Muse']).map((kw) => (
            <span
              key={kw}
              className={`kw-pill ${vb?.last_keyword === kw ? 'active' : ''}`}
            >
              {kw}
            </span>
          ))}
        </div>

        <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--card-border)' }}>
          <div className="control-label" style={{ marginBottom: '6px' }}>自定义中文唤醒词（保存后热重载）</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px' }}>
            {(v.kws_zh_extra ?? []).map((kw, idx) => (
              <div key={`${kw.label}-${idx}`} className="solid-tile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 10px' }}>
                <div>
                  <span className="control-label" style={{ fontSize: '13px' }}>{kw.label}</span>
                  <span className="control-desc" style={{ marginLeft: '8px', fontFamily: 'var(--font-mono)', fontSize: '11.5px' }}>{kw.pinyin}</span>
                </div>
                <GlassButton
                  variant="clear"
                  size="sm"
                  onClick={() => onUpdateVoice({ kws_zh_extra: (v.kws_zh_extra ?? []).filter((_, i) => i !== idx) })}
                  icon={<Trash2 size={13} />}
                  aria-label={`移除 ${kw.label}`}
                />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              className="native-input"
              style={{ width: '130px' }}
              placeholder="名称，如 你好小猫"
              value={newKwLabel}
              onChange={(e) => setNewKwLabel(e.target.value)}
            />
            <input
              type="text"
              className="native-input"
              style={{ flex: 1, minWidth: '180px' }}
              placeholder="声韵拼音，如 n ǐ h ǎo x iǎo m āo"
              value={newKwPinyin}
              onChange={(e) => setNewKwPinyin(e.target.value)}
            />
            <GlassButton
              variant="glass"
              size="sm"
              onClick={() => {
                const label = newKwLabel.trim();
                const pinyin = newKwPinyin.trim();
                if (!label || !pinyin) {
                  onToast('请同时填写显示名称和声韵拼音', false);
                  return;
                }
                onUpdateVoice({ kws_zh_extra: [...(v.kws_zh_extra ?? []), { label, pinyin }] });
                setNewKwLabel('');
                setNewKwPinyin('');
              }}
              icon={<Plus size={14} />}
            >
              添加
            </GlassButton>
          </div>
        </div>
      </section>

      <div className="equal-2">
        {/* Wake & Call Parameters */}
        <section className="content-card">
          <div className="card-head">
            <div className="card-title-group">
              <span className="card-icon">
                <Mic size={16} />
              </span>
              <div>
                <h2 className="card-title">唤醒与通话参数</h2>
                <div className="card-sub">调节语音引擎模式、灵敏度、增益与静音超时</div>
              </div>
            </div>
          </div>

          <div className="control-group">
            <div className="seg-box">
              <span className="seg-box-label">语音助手模式</span>
              <GlassSegmented
                options={['Meta Muse 实时语音', '仅信息面板（关闭语音）']}
                value={v.provider === 'none' ? 1 : 0}
                size="sm"
                onChange={(i) => onUpdateVoice({ provider: i === 1 ? 'none' : 'muse' })}
                aria-label="语音助手模式"
              />
            </div>

            <div className="control-row">
              <div>
                <div className="control-label">启用本地双语唤醒</div>
                <div className="control-desc">sherpa-onnx 真实语音模型（中英文离线识别）</div>
              </div>
              <GlassSwitch
                checked={v.wake_enabled}
                onChange={(checked) => onUpdateVoice({ wake_enabled: checked })}
                aria-label="启用本地双语唤醒"
              />
            </div>

            <div className="control-row">
              <div>
                <div className="control-label">启用内置默认中文唤醒词</div>
                <div className="control-desc">添加自定义四字唤醒词后可关闭，减少词表干扰</div>
              </div>
              <GlassSwitch
                checked={v.kws_use_default_zh ?? true}
                onChange={(checked) => onUpdateVoice({ kws_use_default_zh: checked })}
                aria-label="启用内置默认中文唤醒词"
              />
            </div>

            <div className="control-row">
              <div>
                <div className="control-label">启用 Meta 实验性 Hey Muse 模型</div>
                <div className="control-desc">合成语音实验模型在安静环境下易误触，默认关闭</div>
              </div>
              <GlassSwitch
                checked={v.meta_wake_enabled ?? false}
                onChange={(checked) => onUpdateVoice({ meta_wake_enabled: checked })}
                aria-label="启用 Meta 实验性 Hey Muse 模型"
              />
            </div>

            <div className="seg-box">
              <span className="seg-box-label">唤醒灵敏度</span>
              <GlassSegmented
                options={SENS_LABELS}
                value={sensIdx}
                size="sm"
                onChange={(i) => onUpdateVoice({ wake_sensitivity: SENS_OPTIONS[i] })}
                aria-label="唤醒灵敏度"
              />
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">麦克风软件增益</span>
                <span className="slider-val tabular">{v.mic_gain.toFixed(1)}×</span>
              </div>
              <GlassSlider
                min={1}
                max={20}
                step={0.5}
                value={v.mic_gain}
                onChange={(val) => onUpdateVoice({ mic_gain: Number(val.toFixed(1)) })}
                aria-label="麦克风软件增益"
              />
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">Muse 回答音量增益</span>
                <span className="slider-val tabular">{(v.playback_gain ?? 2.6).toFixed(1)}×</span>
              </div>
              <GlassSlider
                min={1}
                max={5}
                step={0.1}
                value={v.playback_gain ?? 2.6}
                onChange={(val) => onUpdateVoice({ playback_gain: Number(val.toFixed(1)) })}
                aria-label="Muse 回答音量增益"
              />
              <div className="control-desc" style={{ marginTop: '4px' }}>自动软限幅防破音，调至与小爱同学音量一致</div>
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">实时通话静音超时</span>
                <span className="slider-val tabular">{v.voice_idle_timeout} 秒</span>
              </div>
              <GlassSlider
                min={8}
                max={60}
                step={1}
                value={v.voice_idle_timeout}
                onChange={(val) => onUpdateVoice({ voice_idle_timeout: Math.round(val) })}
                aria-label="实时通话静音超时"
              />
            </div>

            <div className="slider-block">
              <div className="slider-head">
                <span className="control-label">播完自动回主屏</span>
                <span className="slider-val tabular">{v.auto_return_sec} 秒</span>
              </div>
              <GlassSlider
                min={5}
                max={120}
                step={1}
                value={v.auto_return_sec}
                onChange={(val) => onUpdateVoice({ auto_return_sec: Math.round(val) })}
                aria-label="播完自动回主屏"
              />
            </div>
          </div>
        </section>

        {/* Thread ID & TTS Settings */}
        <section className="content-card">
          <div className="card-head">
            <div className="card-title-group">
              <span className="card-icon ok">
                <Volume2 size={16} />
              </span>
              <div>
                <h2 className="card-title">旁聊会话与 TTS 播报</h2>
                <div className="card-sub">所有语音与后台问答共用固定旁聊</div>
              </div>
            </div>
          </div>

          <div className="control-group">
            <div className="field">
              <label htmlFor="cfg-thread-id">
                <MessageCircle size={13} style={{ verticalAlign: '-2px', marginRight: '5px' }} />
                Muse 旁聊 Thread ID (UUID)
              </label>
              <input
                id="cfg-thread-id"
                type="text"
                className="native-input tabular"
                style={{ fontFamily: 'var(--font-mono)', fontSize: '12.5px' }}
                value={v.thread_id}
                onChange={(e) => onUpdateVoice({ thread_id: e.target.value })}
                placeholder="留空或点击下方新建旁聊自动生成 UUID"
              />
              <div className="btn-grid" style={{ marginTop: '4px' }}>
                <GlassButton
                  variant="glass"
                  size="sm"
                  onClick={handleNewThread}
                  icon={<PlusCircle size={15} />}
                >
                  新建旁聊
                </GlassButton>
                <GlassButton
                  variant="glass"
                  size="sm"
                  onClick={() => void handleCopyThread()}
                  icon={<Copy size={14} />}
                >
                  复制 ID
                </GlassButton>
              </div>
            </div>

            <div className="control-row">
              <div>
                <div className="control-label">开启回复 TTS 播报</div>
                <div className="control-desc">文字提问后自动合成 MP3 下发播报</div>
              </div>
              <GlassSwitch
                checked={v.tts_enabled}
                onChange={(checked) => onUpdateVoice({ tts_enabled: checked })}
                aria-label="开启回复 TTS 播报"
              />
            </div>

            <div className="control-row">
              <div>
                <div className="control-label">开启思考过渡语</div>
                <div className="control-desc">转接 Muse 思考期间先播放提示语</div>
              </div>
              <GlassSwitch
                checked={v.thinking_tts_enabled}
                onChange={(checked) => onUpdateVoice({ thinking_tts_enabled: checked })}
                aria-label="开启思考过渡语"
              />
            </div>

            <div className="status-banner" style={{ marginTop: 0 }}>
              <strong>音色说明：</strong>语音唤醒（{mascotName} / Hey Muse）与「立即对话」直接播放 <strong>Meta Muse 原声</strong>；下方 edge-tts 音色仅用于后台文字提问与思考过渡语。
            </div>

            <div className="field-grid">
              <div className="field">
                <label htmlFor="cfg-tts-voice">TTS 音色（edge-tts）</label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <select
                    id="cfg-tts-voice"
                    className="native-select"
                    style={{ flex: 1, minWidth: 0 }}
                    value={v.tts_voice}
                    onChange={(e) => {
                      stopPreview();
                      onUpdateVoice({ tts_voice: e.target.value });
                    }}
                  >
                    <option value="zh-CN-XiaoxiaoNeural">晓晓（温暖女声）</option>
                    <option value="zh-CN-XiaoyiNeural">晓伊（活泼女声）</option>
                    <option value="zh-CN-YunxiNeural">云希（阳光男声）</option>
                    <option value="zh-CN-YunjianNeural">云健（沉稳男声）</option>
                    <option value="zh-CN-liaoning-XiaobeiNeural">晓北（东北口音）</option>
                  </select>
                  <GlassButton
                    variant={previewPlaying ? 'destructive' : 'glass'}
                    size="sm"
                    disabled={previewLoading}
                    onClick={() => void handlePreviewTts()}
                    icon={previewPlaying ? <Square size={14} /> : <Play size={14} />}
                    style={{ flexShrink: 0 }}
                  >
                    {previewLoading ? '合成…' : previewPlaying ? '停止' : '试听'}
                  </GlassButton>
                </div>
              </div>
              <div className="field">
                <label htmlFor="cfg-tts-rate">TTS 语速</label>
                <input
                  id="cfg-tts-rate"
                  type="text"
                  className="native-input"
                  value={v.tts_rate}
                  onChange={(e) => onUpdateVoice({ tts_rate: e.target.value })}
                  placeholder="+6%"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="cfg-phrase">思考过渡语</label>
              <input
                id="cfg-phrase"
                type="text"
                className="native-input"
                value={v.thinking_phrase}
                onChange={(e) => onUpdateVoice({ thinking_phrase: e.target.value })}
              />
            </div>

            <div className="field">
              <label htmlFor="cfg-triggers">备用文本触发词（逗号分隔，仅 legacy API 使用）</label>
              <textarea
                id="cfg-triggers"
                className="native-textarea"
                style={{ minHeight: '64px' }}
                value={(v.triggers || []).join('，')}
                onChange={(e) => {
                  const arr = e.target.value
                    .split(/[,，\n]+/)
                    .map((s) => s.trim())
                    .filter(Boolean);
                  onUpdateVoice({ triggers: arr });
                }}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Security Baseline Status (Feature C) */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <ShieldCheck size={16} />
            </span>
            <div>
              <h2 className="card-title">安全收紧状态</h2>
              <div className="card-sub">Muse SDK 受限模式与本机回环鉴权实时检测</div>
            </div>
          </div>
        </div>
        <div className="tile-grid-3">
          {[
            {
              label: '受限命令模式',
              ok: Boolean(dashboard?.security?.musegadget_restricted),
              on: '已启用 · 仅 lx04.*',
              off: '未检测到 drop-in',
            },
            {
              label: '回环令牌保护',
              ok: Boolean(dashboard?.security?.gadget_token_enabled),
              on: '已启用 · 18091/gadget',
              off: '未配置令牌',
            },
            {
              label: '/ws/voice 令牌',
              ok: Boolean(dashboard?.security?.voice_ws_token_enabled ?? dashboard?.voice_token_enabled),
              on: '已启用 · 局域网鉴权',
              off: '未启用（仅内网）',
            },
          ].map((item) => (
            <div key={item.label} className="solid-tile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span className="control-label" style={{ fontSize: '13px' }}>{item.label}</span>
              <span className={`pill ${item.ok ? 'pill-ok' : 'pill-warn'}`}>{item.ok ? item.on : item.off}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Cached Briefings Card (Feature B: Admin UI management for all 3 slots) */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <MessageCircle size={16} />
            </span>
            <div>
              <h2 className="card-title">晨报 / 晚报 / 自定义简报缓存</h2>
              <div className="card-sub">Muse 调用 lx04.briefing 静默缓存，呼叫音箱「念一下今早的晨报」秒开播放（优先 Muse 原声）</div>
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
            <GlassButton
              variant="glass"
              size="sm"
              onClick={() => setShowManualBriefing((x) => !x)}
              icon={showManualBriefing ? <ChevronUp size={13} /> : <Plus size={13} />}
            >
              {showManualBriefing ? '收起写入' : '手动写入 / 测试'}
            </GlassButton>
          </div>
        </div>

        <div className="tile-grid-3">
          {([
            { slot: 'morning' as BriefingSlot, label: '晨报 (morning)' },
            { slot: 'evening' as BriefingSlot, label: '晚报 (evening)' },
            { slot: 'custom' as BriefingSlot, label: '自定义 (custom)' },
          ]).map(({ slot, label }) => {
            const item = briefings[slot];
            const isExpanded = expandedSlot === slot;
            return (
              <div key={slot} className="solid-tile" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="control-label" style={{ fontSize: '13.5px' }}>{item?.title || label}</div>
                    <div className="control-desc">
                      {item
                        ? `已缓存 · ${item.saved_at_str || '--'} · ${item.audio_source === 'muse_tts' ? 'Muse 原声' : item.audio_ready ? 'TTS 音频' : '合成中…'}`
                        : '尚未收到推送'}
                    </div>
                  </div>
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
                      background: 'rgba(15, 23, 42, 0.08)',
                    }}
                  >
                    {item.text || '（无正文）'}
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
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
                        .then((d) => onToast(d?.ok ? `已在音箱播报${label}` : '播报失败', Boolean(d?.ok)))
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
                  <GlassButton
                    variant="clear"
                    size="sm"
                    disabled={!item}
                    onClick={() => {
                      fetch(`/api/briefing/${slot}`, { method: 'DELETE' })
                        .then((r) => r.json())
                        .then((d) => {
                          if (d?.ok) {
                            onToast(`已删除${label}`);
                            if (expandedSlot === slot) setExpandedSlot('');
                            loadBriefings();
                          } else {
                            onToast('删除失败', false);
                          }
                        })
                        .catch(() => onToast('删除请求失败', false));
                    }}
                    icon={<Trash2 size={13} />}
                  >
                    删除
                  </GlassButton>
                </div>
              </div>
            );
          })}
        </div>

        {showManualBriefing && (
          <div className="solid-tile" style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="native-input"
                style={{ width: '160px' }}
                value={manualSlot}
                onChange={(e) => setManualSlot(e.target.value as BriefingSlot)}
                aria-label="简报槽位"
              >
                <option value="morning">morning 晨报</option>
                <option value="evening">evening 晚报</option>
                <option value="custom">custom 自定义</option>
              </select>
              <input
                className="native-input"
                style={{ flex: 1, minWidth: '180px' }}
                placeholder="标题（如：今早晨报 / 推送测试）"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
              />
            </div>
            <textarea
              className="native-textarea"
              style={{ minHeight: '84px' }}
              placeholder="输入简报正文（最多 4000 字）"
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
            />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <GlassSwitch
                  checked={manualSpeak}
                  onChange={setManualSpeak}
                  aria-label="保存后立即在音箱播报"
                />
                <span className="control-desc">保存后立即在音箱播报</span>
              </div>
              <GlassButton
                variant="glass"
                size="sm"
                disabled={manualSaving || !manualText.trim()}
                onClick={() => {
                  setManualSaving(true);
                  fetch('/api/briefing/save', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      slot: manualSlot,
                      title: manualTitle.trim(),
                      text: manualText.trim(),
                      speak: manualSpeak,
                    }),
                  })
                    .then((r) => r.json())
                    .then((d) => {
                      if (d?.ok) {
                        onToast(manualSpeak ? '已保存并在音箱播报' : '已静默缓存，后台正在准备音频');
                        setManualText('');
                        setManualTitle('');
                        loadBriefings();
                      } else {
                        onToast(d?.error || '保存失败', false);
                      }
                    })
                    .catch(() => onToast('保存请求失败', false))
                    .finally(() => setManualSaving(false));
                }}
              >
                {manualSaving ? '写入中…' : '保存简报'}
              </GlassButton>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
