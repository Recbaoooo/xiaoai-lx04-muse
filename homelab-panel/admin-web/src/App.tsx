import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GlassButton, GlassCard, GlassNav } from '@zakisheriff/liquid-glass';
import {
  History,
  LayoutDashboard,
  LayoutGrid,
  Mic,
  Monitor,
  RotateCcw,
  Save,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  askMuse,
  fetchConfig,
  fetchDashboard,
  fetchHistory,
  previewMascotState,
  saveConfig,
  sendLx04Action,
  setAuraConfig,
  setDisplayMode,
  setPanelTheme,
  triggerVoice,
} from './api';
import { DiagnosticsSheet } from './components/DiagnosticsSheet';
import { DisplayTab } from './components/DisplayTab';
import { HistoryTab } from './components/HistoryTab';
import { LayoutTab } from './components/LayoutTab';
import { OverviewTab } from './components/OverviewTab';
import { TopBar } from './components/TopBar';
import { VoiceTab } from './components/VoiceTab';
import type {
  AuraFont,
  AuraMood,
  AuraSurf,
  DashboardData,
  DisplayMode,
  EffectiveTheme,
  HistoryItem,
  LayoutPreset,
  Lx04Action,
  MascotState,
  PanelConfig,
  ThemeMode,
} from './types';

const UI_THEME_KEY = 'lx04-admin-ui-theme';

function getInitialUiTheme(): EffectiveTheme {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(UI_THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
    if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  }
  return 'dark';
}

const NAV_ITEMS = [
  { label: '总览', icon: <LayoutDashboard size={20} /> },
  { label: '布局', icon: <LayoutGrid size={20} /> },
  { label: '语音', icon: <Mic size={20} /> },
  { label: '面板', icon: <Monitor size={20} /> },
  { label: '记录', icon: <History size={20} /> },
];

export default function App() {
  const [activeTab, setActiveTab] = useState(0);
  const [uiTheme, setUiTheme] = useState<EffectiveTheme>(getInitialUiTheme);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [savedConfig, setSavedConfig] = useState<PanelConfig | null>(null);
  const [draftConfig, setDraftConfig] = useState<PanelConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
  const [authBannerDismissed, setAuthBannerDismissed] = useState(false);
  const [toast, setToast] = useState<{ msg: string; ok: boolean } | null>(null);

  const pollBusyRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, ok = true) => {
    setToast({ msg, ok });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  // Apply data-theme to <html> for CSS + @zakisheriff/liquid-glass
  useEffect(() => {
    document.documentElement.dataset.theme = uiTheme;
    try {
      window.localStorage.setItem(UI_THEME_KEY, uiTheme);
    } catch {
      // ignore storage errors
    }
  }, [uiTheme]);

  const refreshDashboard = useCallback(async () => {
    if (pollBusyRef.current) return;
    pollBusyRef.current = true;
    try {
      const data = await fetchDashboard();
      setDashboard(data);
    } catch {
      // ignore transient polling failure
    } finally {
      pollBusyRef.current = false;
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await fetchHistory();
      setHistory(res.items ?? []);
    } catch {
      // ignore transient polling failure
    }
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await fetchConfig();
      setSavedConfig(cfg);
      setDraftConfig(cfg);
    } catch {
      showToast('加载配置失败', false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadConfig();
    void refreshDashboard();
    void refreshHistory();

    const tDash = window.setInterval(() => void refreshDashboard(), 2500);
    const tHist = window.setInterval(() => void refreshHistory(), 5000);
    return () => {
      window.clearInterval(tDash);
      window.clearInterval(tHist);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [loadConfig, refreshDashboard, refreshHistory]);

  const hasUnsavedChanges = useMemo(() => {
    if (!savedConfig || !draftConfig) return false;
    return JSON.stringify(savedConfig) !== JSON.stringify(draftConfig);
  }, [savedConfig, draftConfig]);

  const layoutDirty = useMemo(() => {
    if (!savedConfig || !draftConfig) return false;
    return (
      JSON.stringify(savedConfig.layouts) !== JSON.stringify(draftConfig.layouts) ||
      savedConfig.display.active_layout_id !== draftConfig.display.active_layout_id ||
      savedConfig.display.aura_mood !== draftConfig.display.aura_mood ||
      savedConfig.display.aura_surf !== draftConfig.display.aura_surf ||
      savedConfig.display.aura_font !== draftConfig.display.aura_font
    );
  }, [savedConfig, draftConfig]);

  const voiceDirty = useMemo(() => {
    if (!savedConfig || !draftConfig) return false;
    return JSON.stringify(savedConfig.voice) !== JSON.stringify(draftConfig.voice);
  }, [savedConfig, draftConfig]);

  const displayDirty = useMemo(() => {
    if (!savedConfig || !draftConfig) return false;
    return (
      JSON.stringify(savedConfig.weather) !== JSON.stringify(draftConfig.weather) ||
      JSON.stringify(savedConfig.theme) !== JSON.stringify(draftConfig.theme) ||
      JSON.stringify(savedConfig.mascot) !== JSON.stringify(draftConfig.mascot) ||
      JSON.stringify(savedConfig.network) !== JSON.stringify(draftConfig.network) ||
      JSON.stringify(savedConfig.homelab) !== JSON.stringify(draftConfig.homelab) ||
      savedConfig.display.aura_mood !== draftConfig.display.aura_mood ||
      savedConfig.display.aura_surf !== draftConfig.display.aura_surf ||
      savedConfig.display.aura_font !== draftConfig.display.aura_font
    );
  }, [savedConfig, draftConfig]);

  const handleSaveConfig = async () => {
    if (!draftConfig || saving) return;
    setSaving(true);
    try {
      const res = await saveConfig(draftConfig);
      if (res.ok) {
        const next = res.config ?? draftConfig;
        setSavedConfig(next);
        setDraftConfig(next);
        showToast('配置已保存并生效');
        void refreshDashboard();
      } else {
        showToast(res.error ? `保存失败：${res.error}` : '保存失败', false);
      }
    } catch {
      showToast('网络错误，保存失败', false);
    } finally {
      setSaving(false);
    }
  };

  const handleRevertConfig = () => {
    if (savedConfig) {
      setDraftConfig(savedConfig);
      showToast('已还原未保存的更改');
    }
  };

  const handleTriggerVoice = async () => {
    try {
      const res = await triggerVoice();
      showToast(res.ok ? '已唤醒实时语音对话' : `失败：${res.error ?? '语音桥离线'}`, res.ok);
      void refreshDashboard();
    } catch {
      showToast('语音桥离线', false);
    }
  };

  const handleAction = async (action: Lx04Action) => {
    try {
      const res = await sendLx04Action(action);
      showToast(res.ok ? '指令已发送' : `失败：${res.error ?? ''}`, res.ok);
      void refreshDashboard();
    } catch {
      showToast('发送指令失败', false);
    }
  };

  const handleDisplayMode = async (mode: DisplayMode) => {
    try {
      const res = await setDisplayMode(mode, draftConfig?.display.active_layout_id);
      const nextMode = res.mode ?? mode;
      const nextActive = res.active_layout_id ?? draftConfig?.display.active_layout_id;
      setSavedConfig((prev) =>
        prev
          ? { ...prev, display: { ...prev.display, mode: nextMode, active_layout_id: nextActive ?? prev.display.active_layout_id } }
          : prev,
      );
      setDraftConfig((prev) =>
        prev
          ? { ...prev, display: { ...prev.display, mode: nextMode, active_layout_id: nextActive ?? prev.display.active_layout_id } }
          : prev,
      );
      const label = nextMode === 'living' ? '客厅模式' : nextMode === 'custom' ? '自定义布局模式' : '桌搭模式';
      showToast(`已切换为${label}`);
      void refreshDashboard();
    } catch {
      showToast('切换显示模式失败', false);
    }
  };

  const handleChangeLayouts = (nextLayouts: LayoutPreset[], nextActiveId: string) => {
    setDraftConfig((prev) =>
      prev
        ? {
            ...prev,
            layouts: nextLayouts,
            display: { ...prev.display, active_layout_id: nextActiveId },
          }
        : prev,
    );
  };

  const handleSaveAndPushLayout = async () => {
    if (!draftConfig || saving) return;
    setSaving(true);
    try {
      const nextDraft: PanelConfig = {
        ...draftConfig,
        display: {
          ...draftConfig.display,
          mode: 'custom',
        },
      };
      const res = await saveConfig(nextDraft);
      if (res.ok) {
        const saved = res.config ?? nextDraft;
        setSavedConfig(saved);
        setDraftConfig(saved);
        await setDisplayMode('custom', saved.display.active_layout_id);
        showToast('自定义布局已保存并推送至 LX04');
        void refreshDashboard();
      } else {
        showToast(res.error ? `推送失败：${res.error}` : '推送失败', false);
      }
    } catch {
      showToast('网络错误，推送失败', false);
    } finally {
      setSaving(false);
    }
  };

  const handleThemeMode = async (mode: ThemeMode) => {
    try {
      const res = await setPanelTheme(mode);
      const nextMode = res.mode ?? mode;
      setSavedConfig((prev) => (prev ? { ...prev, theme: { ...prev.theme, mode: nextMode } } : prev));
      setDraftConfig((prev) => (prev ? { ...prev, theme: { ...prev.theme, mode: nextMode } } : prev));
      const label = nextMode === 'auto' ? '自动昼夜' : nextMode === 'light' ? '日间浅色' : '夜间深色';
      showToast(`LX04 主题已切换为${label}`);
      void refreshDashboard();
    } catch {
      showToast('切换面板主题失败', false);
    }
  };

  const handleAuraInstantChange = async (patch: {
    aura_mood?: AuraMood;
    aura_surf?: AuraSurf;
    aura_font?: AuraFont;
  }) => {
    try {
      const res = await setAuraConfig(patch);
      if (res.ok && res.aura) {
        const nextAura = res.aura;
        setSavedConfig((prev) =>
          prev
            ? {
                ...prev,
                display: {
                  ...prev.display,
                  aura_mood: nextAura.mood,
                  aura_surf: nextAura.surf,
                  aura_font: nextAura.font,
                },
              }
            : prev,
        );
        setDraftConfig((prev) =>
          prev
            ? {
                ...prev,
                display: {
                  ...prev.display,
                  aura_mood: nextAura.mood,
                  aura_surf: nextAura.surf,
                  aura_font: nextAura.font,
                },
              }
            : prev,
        );
        showToast('已同步 Aura 视觉样式至 LX04');
        void refreshDashboard();
      } else {
        showToast(res.error ? `切换失败：${res.error}` : '切换失败', false);
      }
    } catch {
      showToast('切换 Aura 视觉样式失败', false);
    }
  };

  const handleUpdateDisplayAura = (patch: {
    aura_mood?: AuraMood;
    aura_surf?: AuraSurf;
    aura_font?: AuraFont;
  }) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, display: { ...prev.display, ...patch } } : prev,
    );
  };

  const handlePreviewState = async (state: MascotState) => {
    try {
      await previewMascotState(state);
      showToast(`已预览动效：${state}`);
      void refreshDashboard();
    } catch {
      showToast('预览动效失败', false);
    }
  };

  const handleAskMuse = async (text: string): Promise<boolean> => {
    try {
      const res = await askMuse(text);
      if (res.ok) {
        showToast(`已发送给 ${draftConfig?.mascot.name || 'Muse'}`);
        void refreshDashboard();
        return true;
      }
      showToast(res.error === 'busy' ? '当前正忙，请稍候' : `发送失败：${res.error ?? ''}`, false);
      return false;
    } catch {
      showToast('发送失败，请检查服务状态', false);
      return false;
    }
  };

  const handleUpdateVoice = (patch: Partial<PanelConfig['voice']>) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, voice: { ...prev.voice, ...patch } } : prev,
    );
  };

  const handleUpdateWeather = (patch: Partial<PanelConfig['weather']>) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, weather: { ...prev.weather, ...patch } } : prev,
    );
  };

  const handleUpdateTheme = (patch: Partial<PanelConfig['theme']>) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, theme: { ...prev.theme, ...patch } } : prev,
    );
  };

  const handleUpdateMascot = (patch: Partial<PanelConfig['mascot']>) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, mascot: { ...prev.mascot, ...patch } } : prev,
    );
  };

  const handleUpdateNetwork = (patch: Partial<NonNullable<PanelConfig['network']>>) => {
    setDraftConfig((prev) =>
      prev
        ? {
            ...prev,
            network: {
              router_ssh_host: '',
              router_wan_iface: 'pppoe-wan',
              router_lan_bridge: 'br-lan',
              router_label: '路由器',
              ping_targets: ['223.5.5.5', '114.114.114.114'],
              ...(prev.network ?? {}),
              ...patch,
            },
          }
        : prev,
    );
  };

  const handleUpdateServices = (services: NonNullable<PanelConfig['homelab']>['services']) => {
    setDraftConfig((prev) =>
      prev ? { ...prev, homelab: { services } } : prev,
    );
  };

  return (
    <div className="app-shell">
      <div className="lg-scroll-edge-top" aria-hidden="true" />
      <div className="lg-scroll-edge-bottom" aria-hidden="true" />

      <TopBar
        dashboard={dashboard}
        uiTheme={uiTheme}
        onToggleTheme={() => setUiTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onOpenDiagnostics={() => setDiagOpen(true)}
      />

      {dashboard?.auth_warning && !authBannerDismissed && (
        <div className="auth-warning-wrap" role="alert">
          <div className="auth-warning-banner">
            <ShieldAlert size={16} className="auth-warning-icon" />
            <span className="auth-warning-text">{dashboard.auth_warning}</span>
            <button
              type="button"
              className="auth-warning-close"
              onClick={() => setAuthBannerDismissed(true)}
              aria-label="关闭安全提示"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-wrap" role="status" aria-live="polite">
          <GlassCard variant="regular" padding="0" radius="999px" intensity={5}>
            <div className="toast-pill">
              <span className={`toast-dot ${toast.ok ? '' : 'err'}`} />
              <span>{toast.msg}</span>
            </div>
          </GlassCard>
        </div>
      )}

      <main className="main-content">
        {activeTab === 0 && (
          <OverviewTab
            dashboard={dashboard}
            onTriggerVoice={() => void handleTriggerVoice()}
            onAction={(a) => void handleAction(a)}
            onDisplayMode={(m) => void handleDisplayMode(m)}
            onThemeMode={(m) => void handleThemeMode(m)}
            onAuraChange={(p) => void handleAuraInstantChange(p)}
            onPreviewState={(s) => void handlePreviewState(s)}
            onAskMuse={handleAskMuse}
            onOpenVoiceTab={() => setActiveTab(2)}
            onToast={showToast}
          />
        )}

        {activeTab === 1 && draftConfig && (
          <LayoutTab
            dashboard={dashboard}
            layouts={draftConfig.layouts ?? []}
            activeLayoutId={draftConfig.display.active_layout_id}
            auraMood={draftConfig.display.aura_mood ?? dashboard?.aura?.mood ?? 'auto'}
            auraSurf={draftConfig.display.aura_surf ?? dashboard?.aura?.surf ?? 'pure'}
            auraFont={draftConfig.display.aura_font ?? dashboard?.aura?.font ?? 'thin'}
            isCustomModeActive={dashboard?.display_mode === 'custom'}
            saving={saving}
            onChangeLayouts={handleChangeLayouts}
            onUpdateAura={handleUpdateDisplayAura}
            onSaveAndPush={() => void handleSaveAndPushLayout()}
            onToast={showToast}
          />
        )}

        {activeTab === 2 && draftConfig && (
          <VoiceTab
            dashboard={dashboard}
            config={draftConfig}
            onUpdateVoice={handleUpdateVoice}
            onToast={showToast}
          />
        )}

        {activeTab === 3 && draftConfig && (
          <DisplayTab
            dashboard={dashboard}
            config={draftConfig}
            onUpdateDisplayAura={handleUpdateDisplayAura}
            onUpdateWeather={handleUpdateWeather}
            onUpdateTheme={handleUpdateTheme}
            onUpdateMascot={handleUpdateMascot}
            onUpdateNetwork={handleUpdateNetwork}
            onUpdateServices={handleUpdateServices}
            onRefreshDashboard={() => void refreshDashboard()}
            onToast={showToast}
          />
        )}

        {activeTab === 4 && <HistoryTab items={history} />}

        {(activeTab === 1 || activeTab === 2 || activeTab === 3) && !draftConfig && (
          <section className="content-card">
            <div className="empty-state">正在加载系统配置…</div>
          </section>
        )}
      </main>

      {hasUnsavedChanges && (
        <div className="save-bar-wrap">
          <GlassCard variant="regular" padding="0" radius="999px" intensity={6} className="save-bar-shell">
            <div className="save-bar">
              <div className="save-bar-text">
                <span className="dot warn" />
                <span>有未保存的配置更改</span>
              </div>
              <div className="save-bar-actions">
                <GlassButton
                  variant="clear"
                  size="sm"
                  onClick={handleRevertConfig}
                  icon={<RotateCcw size={14} />}
                >
                  还原
                </GlassButton>
                <GlassButton
                  variant="filled"
                  size="sm"
                  disabled={saving}
                  onClick={() => void handleSaveConfig()}
                  icon={<Save size={14} />}
                >
                  {saving ? '保存中…' : '保存并生效'}
                </GlassButton>
              </div>
            </div>
          </GlassCard>
        </div>
      )}

      <nav className="bottom-nav-wrap" aria-label="主导航">
        <div className="bottom-nav-host">
          <GlassNav
            items={NAV_ITEMS}
            activeIndex={activeTab}
            onChange={setActiveTab}
            intensity={6}
            className="admin-bottom-nav"
            aria-label="控制台分页"
          />
          {layoutDirty && activeTab !== 1 && (
            <span
              className="nav-badge-dot"
              style={{ left: `calc(4px + (100% - 8px) * ${(1 + 0.62) / 5})` }}
              aria-hidden="true"
            />
          )}
          {voiceDirty && activeTab !== 2 && (
            <span
              className="nav-badge-dot"
              style={{ left: `calc(4px + (100% - 8px) * ${(2 + 0.62) / 5})` }}
              aria-hidden="true"
            />
          )}
          {displayDirty && activeTab !== 3 && (
            <span
              className="nav-badge-dot"
              style={{ left: `calc(4px + (100% - 8px) * ${(3 + 0.62) / 5})` }}
              aria-hidden="true"
            />
          )}
        </div>
      </nav>

      <DiagnosticsSheet
        open={diagOpen}
        dashboard={dashboard}
        onClose={() => setDiagOpen(false)}
        onTriggerVoice={() => void handleTriggerVoice()}
        onAction={(a) => void handleAction(a)}
      />
    </div>
  );
}
