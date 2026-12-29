export type DisplayMode = 'desk' | 'living' | 'custom';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type EffectiveTheme = 'light' | 'dark';
export type AuraMood = 'auto' | 'aurora' | 'porcelain' | 'nebula' | 'dusk';
export type AuraSurf = 'pure' | 'veil';
export type AuraFont = 'thin' | 'geo' | 'mono';

export interface AuraConfig {
  mood: AuraMood;
  surf: AuraSurf;
  font: AuraFont;
}
export type MascotState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'done';
export type WakeSensitivity = 'low' | 'default' | 'high';
export type Lx04Action = 'show_panel' | 'open_clock' | 'reload' | 'test_tts' | 'stop_audio';

export type WidgetType =
  | 'clock'
  | 'time_only'
  | 'date_only'
  | 'weather'
  | 'mascot'
  | 'network'
  | 'homelab'
  | 'services'
  | 'mini_bar'
  | 'quick_actions'
  | 'note';

export type BackgroundType = 'theme' | 'solid' | 'gradient' | 'image';
export type BackgroundTextTone = 'auto' | 'light' | 'dark';

export interface LayoutBackground {
  type: BackgroundType;
  color: string;
  gradient: string;
  image: string;
  dim: number;
  card_opacity: number;
  text_tone: BackgroundTextTone;
}

export interface BackgroundItem {
  name: string;
  url: string;
}

export interface LayoutWidget {
  id: string;
  type: WidgetType;
  x: number;
  y: number;
  w: number;
  h: number;
  font_scale: number;
  text: string;
  buttons?: BottomBarItemId[];
}

export type BottomBarItemId =
  | 'ask'
  | 'mihome'
  | 'preset'
  | 'night'
  | 'details'
  | 'voice_live'
  | 'mode'
  | 'settings'
  | 'clock'
  | 'briefing';

export interface LayoutPreset {
  id: string;
  name: string;
  show_bottom_bar: boolean;
  bottom_bar_items?: BottomBarItemId[];
  background?: LayoutBackground;
  widgets: LayoutWidget[];
}

export interface WeatherData {
  city: string;
  temp: string;
  condition: string;
  icon: string;
  high: string;
  low: string;
  humidity: string;
  wind: string;
  precip_text: string;
  aqi: number;
  aqi_label: string;
  aqi_tone: 'good' | 'ok' | 'mid' | 'bad' | string;
  updated_at: number;
}

export interface NetworkData {
  online: boolean;
  latency_ms: number | null;
  down_val: string;
  down_unit: string;
  up_val: string;
  up_unit: string;
  devices: number;
  wan_ip: string;
  wan_uptime: string;
  router_load: string;
  router_mem_pct: number;
  router_ok: boolean;
  router_label?: string;
}

export interface HomelabData {
  cpu_pct: number;
  mem_pct: number;
  mem_used: string;
  mem_total: string;
  services: Record<string, boolean>;
  muse_online: boolean;
}

export type MascotPreset = 'orb' | 'bot' | 'custom';
export type MascotVideoSlot = 'orb' | 'working' | 'done' | 'orb_night' | 'working_night' | 'done_night';
export type MascotImageSlot = 'idle' | 'idle_night';

export interface HomelabServiceDef {
  label: string;
  unit: string;
  scope: 'system' | 'user';
  require_socket?: string;
}

export interface NetworkConfig {
  router_ssh_host: string;
  router_wan_iface: string;
  router_lan_bridge: string;
  router_label: string;
  ping_targets: string[];
}

export interface ExtraKeywordDef {
  pinyin: string;
  label: string;
}

export interface MascotMediaStatus {
  preset: MascotPreset;
  name: string;
  has_custom_idle: boolean;
  has_night_idle?: boolean;
  videos: Record<MascotVideoSlot, boolean>;
  idle_url: string;
  idle_night_url?: string;
  media_version: number;
}

export interface MuseRuntimeData {
  name?: string;
  provider?: 'muse' | 'none';
  online: boolean;
  state: MascotState;
  prompt: string;
  reply: string;
  reminder: string;
  updated_at: number;
  busy: boolean;
  audio_source?: string;
  media?: MascotMediaStatus;
}

export interface VoiceBridgeData {
  connected: boolean;
  state: string;
  raw_rms: number;
  boosted_rms: number;
  meta_peak_score: number;
  wake_enabled: boolean;
  sensitivity: WakeSensitivity | string;
  wakes: number;
  kws_ready: boolean;
  kws_reason?: string;
  kws_keywords: string[];
  last_keyword: string;
}

export type BriefingSlot = 'morning' | 'evening' | 'custom';

export interface BriefingItem {
  slot?: BriefingSlot | string;
  title?: string;
  text?: string;
  saved_at?: number;
  saved_at_str?: string;
  audio_ready?: boolean;
  audio_source?: string;
}

export interface SecurityStatus {
  gadget_token_enabled: boolean;
  musegadget_restricted: boolean;
  voice_ws_token_enabled: boolean;
}

export interface DashboardData {
  time: string;
  date: string;
  weekday: string;
  lunar: string;
  city: string;
  display_mode: DisplayMode;
  active_layout_id: string;
  active_layout: LayoutPreset;
  aura?: AuraConfig;
  auth_warning?: string;
  voice_token_enabled?: boolean;
  security?: SecurityStatus;
  theme: {
    mode: ThemeMode;
    effective: EffectiveTheme;
  };
  config_summary: {
    night_brightness: number;
    ambient_interval_sec: number;
  };
  weather: WeatherData;
  network: NetworkData;
  homelab: HomelabData;
  muse: MuseRuntimeData;
  voice_bridge: VoiceBridgeData;
  lx04_online: boolean;
  lx04_last_seen_sec: number | null;
}

export type QuickActionId =
  | 'play_briefing_morning'
  | 'play_briefing_evening'
  | 'mode_desk'
  | 'mode_living'
  | 'mode_custom'
  | 'next_preset'
  | 'theme_dark'
  | 'theme_light'
  | 'theme_auto'
  | 'aura_mood'
  | 'aura_surf'
  | 'aura_font'
  | 'volume_up'
  | 'volume_down'
  | 'volume_set'
  | 'volume_get'
  | 'stop_audio'
  | 'reload';

export interface QuickActionRule {
  phrase: string;
  action: QuickActionId;
  value?: string;
}

export interface PanelConfig {
  weather: {
    city: string;
    lat: number;
    lon: number;
  };
  display: {
    mode: DisplayMode;
    active_layout_id: string;
    aura_mood?: AuraMood;
    aura_surf?: AuraSurf;
    aura_font?: AuraFont;
  };
  layouts: LayoutPreset[];
  theme: {
    mode: ThemeMode;
    day_start: string;
    night_start: string;
    night_brightness: number;
  };
  mascot: {
    name?: string;
    preset?: MascotPreset;
    ambient_interval_sec: number;
    reminder: string;
  };
  network?: NetworkConfig;
  homelab?: {
    services: HomelabServiceDef[];
  };
  voice: {
    provider?: 'muse' | 'none';
    muse_run_group?: string;
    thread_id: string;
    wake_enabled: boolean;
    meta_wake_enabled?: boolean;
    kws_use_default_zh?: boolean;
    wake_sensitivity: WakeSensitivity;
    mic_gain: number;
    playback_gain?: number;
    voice_idle_timeout: number;
    triggers: string[];
    kws_zh_extra?: ExtraKeywordDef[];
    kws_en_extra?: ExtraKeywordDef[];
    tts_enabled: boolean;
    tts_voice: string;
    tts_rate: string;
    thinking_tts_enabled: boolean;
    thinking_phrase: string;
    max_tts_chars: number;
    auto_return_sec: number;
    quick_actions_enabled?: boolean;
    quick_actions_custom?: QuickActionRule[];
  };
}

export interface HistoryItem {
  time: string;
  date: string;
  source: string;
  prompt: string;
  reply: string;
  elapsed_s: number;
  ok: boolean;
}

export interface ApiOkResponse {
  ok: boolean;
  error?: string;
}

export function generateUuidV4(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
