import { useEffect, useRef, useState } from 'react';
import { GlassButton, GlassSegmented, GlassSlider } from '@zakisheriff/liquid-glass';
import { MapPin, Palette, Plus, Router, Sparkles, SunMoon, Trash2, Upload } from 'lucide-react';
import { deleteMascotAsset, fetchMascotAssets, uploadMascotAsset } from '../api';
import { AURA_FONT_OPTIONS, AURA_MOOD_OPTIONS, AURA_SURF_OPTIONS } from '../layoutUtils';
import type {
  AuraFont,
  AuraMood,
  AuraSurf,
  DashboardData,
  HomelabServiceDef,
  MascotMediaStatus,
  MascotPreset,
  MascotVideoSlot,
  PanelConfig,
} from '../types';

interface DisplayTabProps {
  dashboard: DashboardData | null;
  config: PanelConfig;
  onUpdateDisplayAura: (patch: { aura_mood?: AuraMood; aura_surf?: AuraSurf; aura_font?: AuraFont }) => void;
  onUpdateWeather: (patch: Partial<PanelConfig['weather']>) => void;
  onUpdateTheme: (patch: Partial<PanelConfig['theme']>) => void;
  onUpdateMascot: (patch: Partial<PanelConfig['mascot']>) => void;
  onUpdateNetwork: (patch: Partial<NonNullable<PanelConfig['network']>>) => void;
  onUpdateServices: (services: HomelabServiceDef[]) => void;
  onRefreshDashboard: () => void;
  onToast: (msg: string, ok?: boolean) => void;
}

const CITY_PRESETS = [
  { city: '北京', lat: 39.9042, lon: 116.4074 },
  { city: '上海', lat: 31.2304, lon: 121.4737 },
  { city: '广州', lat: 23.1291, lon: 113.2644 },
  { city: '深圳', lat: 22.5431, lon: 114.0579 },
  { city: '成都', lat: 30.5728, lon: 104.0668 },
];

const VIDEO_SLOTS: { slot: MascotVideoSlot; label: string; desc: string }[] = [
  { slot: 'orb', label: '日间 · 光球/聆听', desc: 'listening / speaking / 待机' },
  { slot: 'working', label: '日间 · 思考中', desc: 'thinking 状态循环播放' },
  { slot: 'done', label: '日间 · 完成', desc: 'done 状态播放一次' },
  { slot: 'orb_night', label: '夜间 · 光球/聆听', desc: '深色主题生效时自动切换' },
  { slot: 'working_night', label: '夜间 · 思考中', desc: '深色主题生效时自动切换' },
  { slot: 'done_night', label: '夜间 · 完成', desc: '深色主题生效时自动切换' },
];

function cropSquareToDataUrl(file: File, size = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片失败'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas 不可用'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(file);
  });
}

export function DisplayTab({
  dashboard,
  config,
  onUpdateDisplayAura,
  onUpdateWeather,
  onUpdateTheme,
  onUpdateMascot,
  onUpdateNetwork,
  onUpdateServices,
  onRefreshDashboard,
  onToast,
}: DisplayTabProps) {
  const { weather, theme, mascot } = config;
  const auraMood: AuraMood = config.display.aura_mood ?? dashboard?.aura?.mood ?? 'auto';
  const auraSurf: AuraSurf = config.display.aura_surf ?? dashboard?.aura?.surf ?? 'pure';
  const auraFont: AuraFont = config.display.aura_font ?? dashboard?.aura?.font ?? 'thin';
  const network = config.network ?? {
    router_ssh_host: '',
    router_wan_iface: 'pppoe-wan',
    router_lan_bridge: 'br-lan',
    router_label: '路由器',
    ping_targets: ['223.5.5.5', '114.114.114.114'],
  };
  const services = config.homelab?.services ?? [];
  const brightPct = Math.round(theme.night_brightness * 100);

  const [media, setMedia] = useState<MascotMediaStatus | null>(dashboard?.muse.media ?? null);
  const [uploadingSlot, setUploadingSlot] = useState<string>('');
  const [newSvcLabel, setNewSvcLabel] = useState('');
  const [newSvcUnit, setNewSvcUnit] = useState('');
  const [newSvcScope, setNewSvcScope] = useState<'system' | 'user'>('system');

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const nightAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRefs = useRef<Partial<Record<MascotVideoSlot, HTMLInputElement | null>>>({});

  useEffect(() => {
    void fetchMascotAssets()
      .then((info) => setMedia(info))
      .catch(() => {});
  }, []);

  const currentPreset: MascotPreset = mascot.preset ?? media?.preset ?? 'orb';

  const handleSelectPreset = (preset: MascotPreset) => {
    if (preset === 'custom' && !media?.has_custom_idle) {
      avatarInputRef.current?.click();
      return;
    }
    onUpdateMascot({ preset });
  };

  const handleUploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    setUploadingSlot('idle');
    try {
      const dataUrl = await cropSquareToDataUrl(file, 512);
      const res = await uploadMascotAsset('idle', dataUrl);
      if (!res.ok) {
        onToast(res.error || '头像上传失败', false);
        return;
      }
      setMedia(res);
      onUpdateMascot({ preset: 'custom' });
      onRefreshDashboard();
      onToast('自定义头像已上传并生效');
    } catch {
      onToast('头像处理或上传失败', false);
    } finally {
      setUploadingSlot('');
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleUploadVideo = async (slot: MascotVideoSlot, file: File | undefined) => {
    if (!file) return;
    if (file.size > 7_500_000) {
      onToast('视频文件过大，建议控制在 5MB 以内的短循环 MP4', false);
      return;
    }
    setUploadingSlot(slot);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const res = await uploadMascotAsset(slot, dataUrl);
      if (!res.ok) {
        onToast(res.error || '视频上传失败（仅支持 MP4）', false);
        return;
      }
      setMedia(res);
      onRefreshDashboard();
      onToast('状态视频已上传并生效');
    } catch {
      onToast('视频上传失败', false);
    } finally {
      setUploadingSlot('');
      const inp = videoInputRefs.current[slot];
      if (inp) inp.value = '';
    }
  };

  const handleUploadNightAvatar = async (file: File | undefined) => {
    if (!file) return;
    setUploadingSlot('idle_night');
    try {
      const dataUrl = await cropSquareToDataUrl(file, 512);
      const res = await uploadMascotAsset('idle_night', dataUrl);
      if (!res.ok) {
        onToast(res.error || '夜间头像上传失败', false);
        return;
      }
      setMedia(res);
      onRefreshDashboard();
      onToast('夜间头像已上传，深色主题下自动切换');
    } catch {
      onToast('夜间头像处理或上传失败', false);
    } finally {
      setUploadingSlot('');
      if (nightAvatarInputRef.current) nightAvatarInputRef.current.value = '';
    }
  };

  const handleDeleteSlot = async (slot: 'idle' | 'idle_night' | MascotVideoSlot) => {
    setUploadingSlot(slot);
    try {
      const res = await deleteMascotAsset(slot);
      if (!res.ok) {
        onToast(res.error || '删除失败', false);
        return;
      }
      setMedia(res);
      if (slot === 'idle' && currentPreset === 'custom') {
        onUpdateMascot({ preset: 'orb' });
      }
      onRefreshDashboard();
      onToast(slot === 'idle' ? '已恢复默认形象' : '已移除状态视频');
    } catch {
      onToast('删除失败', false);
    } finally {
      setUploadingSlot('');
    }
  };

  const handleAddService = () => {
    const label = newSvcLabel.trim();
    const unit = newSvcUnit.trim();
    if (!label || !unit) {
      onToast('请填写显示名和 systemd 服务单元名', false);
      return;
    }
    onUpdateServices([...services, { label, unit, scope: newSvcScope }]);
    setNewSvcLabel('');
    setNewSvcUnit('');
  };

  const handleRemoveService = (idx: number) => {
    onUpdateServices(services.filter((_, i) => i !== idx));
  };

  return (
    <div className="equal-2">
      {/* Aura Canvas Visual Language */}
      <section className="content-card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <Palette size={16} />
            </span>
            <div>
              <h2 className="card-title">Aura Canvas 视觉语言</h2>
              <div className="card-sub">与音箱端「控制中心」双向实时同步（保存后推送生效）</div>
            </div>
          </div>
          <span className="chip accent">
            默认 · 纯无界融底 / 优雅细体
          </span>
        </div>

        <div className="seg-stack">
          <div className="seg-box">
            <span className="seg-box-label">光场氛围（自动：昼瓷白 / 夜极光）</span>
            <GlassSegmented
              options={AURA_MOOD_OPTIONS.map((o) => o.label)}
              value={Math.max(0, AURA_MOOD_OPTIONS.findIndex((o) => o.id === auraMood))}
              size="sm"
              onChange={(i) => onUpdateDisplayAura({ aura_mood: AURA_MOOD_OPTIONS[i].id })}
              aria-label="光场氛围"
            />
          </div>

          <div className="seg-box">
            <span className="seg-box-label">表面质感（无硬边框）</span>
            <GlassSegmented
              options={AURA_SURF_OPTIONS.map((o) => o.label)}
              value={Math.max(0, AURA_SURF_OPTIONS.findIndex((o) => o.id === auraSurf))}
              size="sm"
              onChange={(i) => onUpdateDisplayAura({ aura_surf: AURA_SURF_OPTIONS[i].id })}
              aria-label="表面质感"
            />
          </div>

          <div className="seg-box">
            <span className="seg-box-label">离线数字字形（内置 WOFF2）</span>
            <GlassSegmented
              options={AURA_FONT_OPTIONS.map((o) => o.label)}
              value={Math.max(0, AURA_FONT_OPTIONS.findIndex((o) => o.id === auraFont))}
              size="sm"
              onChange={(i) => onUpdateDisplayAura({ aura_font: AURA_FONT_OPTIONS[i].id })}
              aria-label="离线数字字形"
            />
          </div>
        </div>
      </section>

      {/* Mascot Identity, Presets & Media Upload */}
      <section className="content-card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon ok">
              <Sparkles size={16} />
            </span>
            <div>
              <h2 className="card-title">助手形象、昵称与动效</h2>
              <div className="card-sub">自定义名称、默认形象预设或上传自己的头像与状态短视频</div>
            </div>
          </div>
          {media?.has_custom_idle && (
            <GlassButton
              variant="clear"
              size="sm"
              disabled={uploadingSlot === 'idle'}
              onClick={() => void handleDeleteSlot('idle')}
              icon={<Trash2 size={14} />}
            >
              移除自定义头像
            </GlassButton>
          )}
        </div>

        <div className="equal-2" style={{ marginBottom: '16px' }}>
          <div className="field">
            <label htmlFor="cfg-mascot-name">助手名称（全站同步显示）</label>
            <input
              id="cfg-mascot-name"
              type="text"
              className="native-input"
              maxLength={16}
              value={mascot.name ?? 'Muse'}
              onChange={(e) => onUpdateMascot({ name: e.target.value })}
              placeholder="Muse"
            />
          </div>

          <div className="field">
            <label htmlFor="cfg-reminder">待机提醒文案（形象下方）</label>
            <input
              id="cfg-reminder"
              type="text"
              className="native-input"
              value={mascot.reminder}
              onChange={(e) => onUpdateMascot({ reminder: e.target.value })}
              placeholder="喊「你好缪斯 / Hey Muse」· 小爱原厂"
            />
          </div>
        </div>

        <div style={{ marginBottom: '16px' }}>
          <div className="control-label" style={{ marginBottom: '8px' }}>选择默认形象</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
            {([
              { id: 'orb', title: '极光灵球', img: '/media/mascot/preset/orb', desc: '开源默认 · Liquid Glass' },
              { id: 'bot', title: '桌面小机器人', img: '/media/mascot/preset/bot', desc: '开源预设 · 陪伴风格' },
              {
                id: 'custom',
                title: '自定义头像',
                img: media?.has_custom_idle ? `/media/mascot/idle?v=${media.media_version}` : '',
                desc: media?.has_custom_idle ? '已上传个人头像' : '点击上传 1:1 图片',
              },
            ] as const).map((item) => {
              const selected = currentPreset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectPreset(item.id)}
                  className="solid-tile"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    textAlign: 'left',
                    cursor: 'pointer',
                    border: selected ? '2px solid var(--accent, #007AFF)' : '1px solid var(--card-border)',
                  }}
                >
                  <div style={{ width: '48px', height: '48px', borderRadius: '12px', overflow: 'hidden', background: '#F7F9FC', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {item.img ? (
                      <img src={item.img} alt={item.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Upload size={18} />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="control-label" style={{ fontSize: '13.5px' }}>{item.title}</div>
                    <div className="control-desc" style={{ fontSize: '11.5px' }}>{item.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadAvatar(e.target.files?.[0])}
          />
          <div style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <GlassButton
              variant="glass"
              size="sm"
              disabled={uploadingSlot === 'idle'}
              onClick={() => avatarInputRef.current?.click()}
              icon={<Upload size={14} />}
            >
              {uploadingSlot === 'idle' ? '上传中…' : '上传自定义头像'}
            </GlassButton>
            <input
              ref={nightAvatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              style={{ display: 'none' }}
              onChange={(e) => void handleUploadNightAvatar(e.target.files?.[0])}
            />
            <GlassButton
              variant="glass"
              size="sm"
              disabled={uploadingSlot === 'idle_night'}
              onClick={() => nightAvatarInputRef.current?.click()}
              icon={<Upload size={14} />}
            >
              {uploadingSlot === 'idle_night' ? '上传中…' : media?.has_night_idle ? '替换夜间头像' : '上传夜间头像（可选）'}
            </GlassButton>
            {media?.has_night_idle && (
              <GlassButton
                variant="clear"
                size="sm"
                disabled={uploadingSlot === 'idle_night'}
                onClick={() => void handleDeleteSlot('idle_night')}
                icon={<Trash2 size={13} />}
              >
                移除夜间
              </GlassButton>
            )}
            <span className="control-desc">支持 JPG / PNG / WebP，浏览器自动裁切为 512×512</span>
          </div>
        </div>

        <div style={{ marginBottom: '14px' }}>
          <div className="control-label" style={{ marginBottom: '4px' }}>可选：昼 / 夜状态短视频（MP4，未传夜间版自动回退日间版）</div>
          <div className="tile-grid-3">
            {VIDEO_SLOTS.map(({ slot, label, desc }) => {
              const exists = Boolean(media?.videos?.[slot]);
              return (
                <div className="solid-tile" key={slot} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className="palette-head">
                    <span className="control-label" style={{ fontSize: '13px' }}>{label}</span>
                    <span className={`chip ${exists ? 'ok' : ''}`}>{exists ? '已上传' : '未上传'}</span>
                  </div>
                  <div className="control-desc" style={{ fontSize: '11.5px' }}>{desc}</div>
                  <input
                    ref={(el) => { videoInputRefs.current[slot] = el; }}
                    type="file"
                    accept="video/mp4"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleUploadVideo(slot, e.target.files?.[0])}
                  />
                  <div style={{ display: 'flex', gap: '6px', marginTop: 'auto' }}>
                    <GlassButton
                      variant="glass"
                      size="sm"
                      disabled={uploadingSlot === slot}
                      onClick={() => videoInputRefs.current[slot]?.click()}
                      icon={<Upload size={13} />}
                    >
                      {exists ? '替换' : '上传'}
                    </GlassButton>
                    {exists && (
                      <GlassButton
                        variant="clear"
                        size="sm"
                        disabled={uploadingSlot === slot}
                        onClick={() => void handleDeleteSlot(slot)}
                        icon={<Trash2 size={13} />}
                      >
                        移除
                      </GlassButton>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="slider-block">
          <div className="slider-head">
            <span className="control-label">待机自动播动效间隔（仅上传光球视频后生效）</span>
            <span className="slider-val tabular">{mascot.ambient_interval_sec} 秒</span>
          </div>
          <GlassSlider
            min={15}
            max={600}
            step={5}
            value={mascot.ambient_interval_sec}
            onChange={(val) =>
              onUpdateMascot({ ambient_interval_sec: Math.round(val) })
            }
            aria-label="待机自动播动效间隔"
          />
        </div>

        <details style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: 'var(--surface-subtle)', border: '1px solid var(--border-subtle)' }}>
          <summary style={{ cursor: 'pointer', fontSize: '12.5px', fontWeight: 700, color: 'var(--text-secondary)' }}>
            💡 同机位防跳帧状态视频提示词模板（点击展开）
          </summary>
          <p className="control-desc" style={{ marginTop: '8px', lineHeight: 1.55, userSelect: 'text' }}>
            生成多套状态视频时，请务必使用同一张首帧图片作为参考，并附上约束：
            <br />
            <code>Keep the camera completely locked, identical framing, identical character size, identical background and lighting. Smooth seamless loop starting and ending on the exact same neutral pose as the reference image.</code>
            <br />
            夜间版本只需在同一张首帧基础上将光线改为柔和台灯/夜灯冷色调即可，确保昼夜与状态切换不跳帧。
          </p>
        </details>
      </section>

      {/* Weather Location Card */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <MapPin size={16} />
            </span>
            <div>
              <h2 className="card-title">天气地点与坐标</h2>
              <div className="card-sub">使用 Open-Meteo 实时天气与 PM2.5 数据</div>
            </div>
          </div>
        </div>

        <div className="preset-row" style={{ marginBottom: '12px' }}>
          {CITY_PRESETS.map((c) => (
            <button
              key={c.city}
              type="button"
              className="preset-chip"
              onClick={() => onUpdateWeather({ city: c.city, lat: c.lat, lon: c.lon })}
            >
              {c.city}
            </button>
          ))}
        </div>

        <div className="control-group">
          <div className="field">
            <label htmlFor="cfg-city">天气城市显示名</label>
            <input
              id="cfg-city"
              type="text"
              className="native-input"
              value={weather.city}
              onChange={(e) => onUpdateWeather({ city: e.target.value })}
            />
          </div>

          <div className="field-grid">
            <div className="field">
              <label htmlFor="cfg-lat">纬度 (lat)</label>
              <input
                id="cfg-lat"
                type="number"
                step="0.0001"
                className="native-input tabular"
                value={weather.lat}
                onChange={(e) =>
                  onUpdateWeather({ lat: parseFloat(e.target.value) || 0 })
                }
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-lon">经度 (lon)</label>
              <input
                id="cfg-lon"
                type="number"
                step="0.0001"
                className="native-input tabular"
                value={weather.lon}
                onChange={(e) =>
                  onUpdateWeather({ lon: parseFloat(e.target.value) || 0 })
                }
              />
            </div>
          </div>
        </div>
      </section>

      {/* Day / Night & Brightness */}
      <section className="content-card">
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon warn">
              <SunMoon size={16} />
            </span>
            <div>
              <h2 className="card-title">昼夜切换与亮度</h2>
              <div className="card-sub">自动主题模式按以下时间窗切换深浅色</div>
            </div>
          </div>
        </div>

        <div className="control-group">
          <div className="field-grid">
            <div className="field">
              <label htmlFor="cfg-day-start">日间开始时间 (HH:MM)</label>
              <input
                id="cfg-day-start"
                type="text"
                className="native-input tabular"
                value={theme.day_start}
                onChange={(e) => onUpdateTheme({ day_start: e.target.value })}
                placeholder="07:00"
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-night-start">夜间开始时间 (HH:MM)</label>
              <input
                id="cfg-night-start"
                type="text"
                className="native-input tabular"
                value={theme.night_start}
                onChange={(e) => onUpdateTheme({ night_start: e.target.value })}
                placeholder="21:30"
              />
            </div>
          </div>

          <div className="slider-block">
            <div className="slider-head">
              <span className="control-label">夜间屏幕亮度</span>
              <span className="slider-val tabular">{brightPct}% ({theme.night_brightness.toFixed(2)})</span>
            </div>
            <GlassSlider
              min={0.05}
              max={1}
              step={0.01}
              value={theme.night_brightness}
              onChange={(val) =>
                onUpdateTheme({ night_brightness: Number(val.toFixed(2)) })
              }
              aria-label="夜间屏幕亮度"
            />
          </div>
        </div>
      </section>

      {/* Router Telemetry & Homelab Services */}
      <section className="content-card" style={{ gridColumn: '1 / -1' }}>
        <div className="card-head">
          <div className="card-title-group">
            <span className="card-icon">
              <Router size={16} />
            </span>
            <div>
              <h2 className="card-title">路由器 SSH 采集与 Homelab 服务监控</h2>
              <div className="card-sub">SSH Host 留空则自动关闭软路由采集，仅保留公网延迟与本机资源</div>
            </div>
          </div>
        </div>

        <div className="equal-2" style={{ marginBottom: '14px' }}>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="cfg-router-host">路由器 SSH Host（可选）</label>
              <input
                id="cfg-router-host"
                type="text"
                className="native-input"
                value={network.router_ssh_host}
                onChange={(e) => onUpdateNetwork({ router_ssh_host: e.target.value })}
                placeholder="留空禁用，例如 router"
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-router-label">路由器显示名称</label>
              <input
                id="cfg-router-label"
                type="text"
                className="native-input"
                value={network.router_label}
                onChange={(e) => onUpdateNetwork({ router_label: e.target.value })}
                placeholder="路由器"
              />
            </div>
          </div>

          <div className="field-grid">
            <div className="field">
              <label htmlFor="cfg-wan-iface">WAN 网口名</label>
              <input
                id="cfg-wan-iface"
                type="text"
                className="native-input"
                value={network.router_wan_iface}
                onChange={(e) => onUpdateNetwork({ router_wan_iface: e.target.value })}
                placeholder="pppoe-wan"
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-lan-bridge">LAN 网桥名</label>
              <input
                id="cfg-lan-bridge"
                type="text"
                className="native-input"
                value={network.router_lan_bridge}
                onChange={(e) => onUpdateNetwork({ router_lan_bridge: e.target.value })}
                placeholder="br-lan"
              />
            </div>
          </div>
        </div>

        <div className="control-label" style={{ marginBottom: '8px' }}>监控的 systemd 服务列表</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
          {services.map((svc, idx) => (
            <div key={`${svc.unit}-${idx}`} className="solid-tile" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 12px' }}>
              <div style={{ minWidth: 0 }}>
                <span className="control-label" style={{ fontSize: '13.5px' }}>{svc.label}</span>
                <span className="control-desc" style={{ marginLeft: '8px', fontFamily: 'var(--font-mono)', fontSize: '12px' }}>
                  {svc.unit} ({svc.scope === 'user' ? 'user' : 'system'})
                </span>
              </div>
              <GlassButton
                variant="clear"
                size="sm"
                onClick={() => handleRemoveService(idx)}
                icon={<Trash2 size={14} />}
                aria-label={`移除 ${svc.label}`}
              />
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="native-input"
            style={{ width: '140px' }}
            placeholder="显示名，如 Nginx"
            value={newSvcLabel}
            onChange={(e) => setNewSvcLabel(e.target.value)}
          />
          <input
            type="text"
            className="native-input"
            style={{ flex: 1, minWidth: '180px' }}
            placeholder="systemd 单元，如 nginx.service"
            value={newSvcUnit}
            onChange={(e) => setNewSvcUnit(e.target.value)}
          />
          <select
            className="native-select"
            style={{ width: '110px' }}
            value={newSvcScope}
            onChange={(e) => setNewSvcScope(e.target.value === 'user' ? 'user' : 'system')}
          >
            <option value="system">system</option>
            <option value="user">user</option>
          </select>
          <GlassButton variant="glass" size="sm" onClick={handleAddService} icon={<Plus size={14} />}>
            添加服务
          </GlassButton>
        </div>
      </section>
    </div>
  );
}
