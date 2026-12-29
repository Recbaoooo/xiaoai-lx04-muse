import type {
  ApiOkResponse,
  AuraConfig,
  AuraFont,
  AuraMood,
  AuraSurf,
  BackgroundItem,
  DashboardData,
  DisplayMode,
  HistoryItem,
  Lx04Action,
  MascotMediaStatus,
  MascotState,
  MascotVideoSlot,
  PanelConfig,
  ThemeMode,
} from './types';

async function requestJson<T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as T;
  if (!res.ok && !(data && typeof data === 'object' && 'ok' in data)) {
    throw new Error(`HTTP ${res.status}`);
  }
  return data;
}

export function fetchDashboard(): Promise<DashboardData> {
  return requestJson<DashboardData>('GET', '/api/dashboard');
}

export function fetchConfig(): Promise<PanelConfig> {
  return requestJson<PanelConfig>('GET', '/api/config');
}

export function saveConfig(cfg: PanelConfig): Promise<{ ok: boolean; config?: PanelConfig; error?: string }> {
  return requestJson('POST', '/api/config', cfg);
}

export function fetchHistory(): Promise<{ items: HistoryItem[] }> {
  return requestJson('GET', '/api/history');
}

export function askMuse(text: string): Promise<ApiOkResponse> {
  return requestJson('POST', '/api/muse/ask', { text, source: 'admin' });
}

export function triggerVoice(): Promise<ApiOkResponse> {
  return requestJson('POST', '/api/voice/trigger', {});
}

export function setDisplayMode(
  mode: DisplayMode,
  activeLayoutId?: string,
): Promise<{ ok: boolean; mode?: DisplayMode; active_layout_id?: string; aura?: AuraConfig }> {
  const body: { mode: DisplayMode; active_layout_id?: string } = { mode };
  if (activeLayoutId !== undefined) {
    body.active_layout_id = activeLayoutId;
  }
  return requestJson('POST', '/api/display', body);
}

export function setAuraConfig(patch: {
  aura_mood?: AuraMood;
  aura_surf?: AuraSurf;
  aura_font?: AuraFont;
}): Promise<{ ok: boolean; aura?: AuraConfig; error?: string }> {
  return requestJson('POST', '/api/display', patch);
}

export function setPanelTheme(mode: ThemeMode): Promise<{ ok: boolean; mode?: ThemeMode; effective?: 'light' | 'dark' }> {
  return requestJson('POST', '/api/theme', { mode });
}

export function previewMascotState(state: MascotState, ttl?: number): Promise<{ ok: boolean; state?: MascotState }> {
  return requestJson('POST', '/api/state', {
    state,
    ttl: ttl !== undefined ? ttl : state === 'idle' ? 0 : 12,
  });
}

export function sendLx04Action(action: Lx04Action): Promise<ApiOkResponse> {
  return requestJson('POST', '/api/lx04/action', { action });
}

export function runQuickAction(
  action: string,
  value?: string,
): Promise<{
  ok: boolean;
  error?: string;
  volume?: number;
  min?: number;
  max?: number;
  pct?: number;
  action?: string;
}> {
  return requestJson('POST', '/api/quick_actions/run', { action, value: value ?? '' });
}

export function fetchBackgrounds(): Promise<{ items: BackgroundItem[] }> {
  return requestJson('GET', '/api/backgrounds');
}

export function uploadBackground(
  dataUrl: string,
): Promise<{ ok: boolean; name?: string; url?: string; error?: string }> {
  return requestJson('POST', '/api/backgrounds/upload', { data_url: dataUrl });
}

export async function deleteBackground(name: string): Promise<ApiOkResponse> {
  const res = await fetch(`/api/backgrounds/${encodeURIComponent(name)}`, { method: 'DELETE' });
  return (await res.json()) as ApiOkResponse;
}

export function previewTts(
  voice: string,
  rate: string,
  text?: string,
): Promise<{ ok: boolean; url?: string; error?: string }> {
  return requestJson('POST', '/api/tts/preview', { voice, rate, text });
}

export function fetchMascotAssets(): Promise<MascotMediaStatus> {
  return requestJson<MascotMediaStatus>('GET', '/api/mascot/assets');
}

export function uploadMascotAsset(
  slot: 'idle' | 'idle_night' | MascotVideoSlot,
  dataUrl: string,
): Promise<{ ok: boolean; error?: string } & MascotMediaStatus> {
  return requestJson('POST', '/api/mascot/upload', { slot, data_url: dataUrl });
}

export async function deleteMascotAsset(
  slot: 'idle' | 'idle_night' | MascotVideoSlot,
): Promise<{ ok: boolean; error?: string } & MascotMediaStatus> {
  const res = await fetch(`/api/mascot/${encodeURIComponent(slot)}`, { method: 'DELETE' });
  return (await res.json()) as { ok: boolean; error?: string } & MascotMediaStatus;
}
