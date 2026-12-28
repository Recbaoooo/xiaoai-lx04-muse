import { GlassButton, GlassCard } from '@zakisheriff/liquid-glass';
import { ExternalLink, Moon, Sun } from 'lucide-react';
import type { DashboardData, EffectiveTheme } from '../types';

interface TopBarProps {
  dashboard: DashboardData | null;
  uiTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onOpenDiagnostics: () => void;
}

export function TopBar({
  dashboard,
  uiTheme,
  onToggleTheme,
  onOpenDiagnostics,
}: TopBarProps) {
  const lxOk = Boolean(dashboard?.lx04_online);
  const museOk = Boolean(dashboard?.muse.online);
  const vbOk = Boolean(dashboard?.voice_bridge.connected);
  const rtOk = Boolean(dashboard?.network.router_ok);
  const okCount = [lxOk, museOk, vbOk, rtOk].filter(Boolean).length;

  const mascotName = dashboard?.muse.name || 'Muse';
  const mascotImg = dashboard?.muse.media?.idle_url || '/media/mascot/idle';

  return (
    <header className="topbar-wrap">
      <div className="topbar-inner">
        <div className="topbar-group">
          <GlassCard
            variant="regular"
            padding="0"
            radius="999px"
            intensity={4}
          >
            <div className="brand-card">
              <img
                src={mascotImg}
                alt={mascotName}
                className="brand-avatar"
              />
              <div className="brand-text">
                <span className="brand-title">{mascotName} 控制台</span>
                <span className="brand-sub">XiaoAI LX04 · Homelab</span>
              </div>
            </div>
          </GlassCard>
        </div>

        <div className="topbar-group">
          <GlassCard
            variant="regular"
            padding="0"
            radius="999px"
            intensity={4}
          >
            <button
              type="button"
              className="status-pill-btn"
              onClick={onOpenDiagnostics}
              aria-label="打开设备与服务诊断"
              title="查看设备与服务详情"
            >
              <span className="status-dots" aria-hidden="true">
                <span className={`dot dot-sm ${lxOk ? 'ok' : 'bad'}`} title="LX04" />
                <span className={`dot dot-sm ${museOk ? 'ok' : 'bad'}`} title="Muse" />
                <span className={`dot dot-sm ${vbOk ? 'ok' : 'bad'}`} title="麦克风" />
                <span className={`dot dot-sm ${rtOk ? 'ok' : 'bad'}`} title="路由器" />
              </span>
              <span className="tabular">{okCount}/4</span>
              <span className="status-pill-desktop">
                <span className="status-pill-label">
                  {lxOk ? 'LX04 在线' : 'LX04 离线'}
                </span>
              </span>
            </button>
          </GlassCard>

          <GlassButton
            variant="glass"
            size="md"
            intensity={4}
            onClick={onToggleTheme}
            aria-label={uiTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
            title={uiTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
            icon={uiTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          />

          <GlassButton
            variant="glass"
            size="md"
            intensity={4}
            href="/"
            target="_blank"
            rel="noreferrer"
            aria-label="打开 800×480 面板预览"
            title="打开 800×480 面板预览"
            icon={<ExternalLink size={17} />}
          />
        </div>
      </div>
    </header>
  );
}
