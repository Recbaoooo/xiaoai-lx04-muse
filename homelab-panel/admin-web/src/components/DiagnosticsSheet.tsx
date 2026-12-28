import { GlassButton, GlassSheet } from '@zakisheriff/liquid-glass';
import { Mic, RefreshCw, Router, Server, X } from 'lucide-react';
import type { DashboardData, Lx04Action } from '../types';

interface DiagnosticsSheetProps {
  open: boolean;
  dashboard: DashboardData | null;
  onClose: () => void;
  onTriggerVoice: () => void;
  onAction: (action: Lx04Action) => void;
}

export function DiagnosticsSheet({
  open,
  dashboard,
  onClose,
  onTriggerVoice,
  onAction,
}: DiagnosticsSheetProps) {
  const services = Object.entries(dashboard?.homelab.services ?? {});
  const net = dashboard?.network;
  const vb = dashboard?.voice_bridge;
  const mascotName = dashboard?.muse.name || 'Muse';

  return (
    <GlassSheet
      open={open}
      onClose={onClose}
      aria-label="设备与服务诊断"
    >
      <div className="sheet-inner">
        <div className="sheet-header">
          <div>
            <h2 className="sheet-title">设备与服务诊断</h2>
            <p className="sheet-sub">
              {dashboard?.lx04_online
                ? `LX04 心跳正常（${dashboard.lx04_last_seen_sec ?? 0}s 前）`
                : 'LX04 当前离线'}
              {' · '}
              {vb?.connected ? '语音桥已连接' : '语音桥断开'}
            </p>
          </div>
          <button
            type="button"
            className="sheet-close-btn"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="关闭诊断面板"
            title="关闭"
          >
            <X size={16} />
          </button>
        </div>

        {/* Homelab Services (SOLID inner tiles — zero glass on glass) */}
        <div>
          <div className="sheet-section-title">
            <Server size={12} style={{ verticalAlign: '-1px', marginRight: '5px' }} />
            Homelab 核心服务
          </div>
          <div className="sheet-svc-grid">
            {services.length === 0 ? (
              <div className="sheet-tile" style={{ gridColumn: '1 / -1', fontSize: '13px', color: 'var(--text-muted)' }}>
                正在获取服务状态…
              </div>
            ) : (
              services.map(([name, active]) => (
                <div className="sheet-svc-row" key={name}>
                  <span>{name}</span>
                  <span className={`chip ${active ? 'ok' : 'danger'}`}>
                    <span className={`dot dot-sm ${active ? 'ok' : 'bad'}`} />
                    {active ? '运行中' : '停止'}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* OpenWrt Router */}
        <div>
          <div className="sheet-section-title">
            <Router size={12} style={{ verticalAlign: '-1px', marginRight: '5px' }} />
            {net?.router_label || '路由器'}状态
          </div>
          <div className="tile-grid-2">
            <div className="sheet-tile">
              <div className="tile-k">WAN IP / 在线时长</div>
              <div className="tile-v tabular" style={{ fontSize: '16px' }}>
                {net?.wan_ip ?? '--'}
              </div>
              <div className="tile-meta">{net?.wan_uptime ?? '--'}</div>
            </div>
            <div className="sheet-tile">
              <div className="tile-k">负载 / 内存 / 设备</div>
              <div className="tile-v tabular" style={{ fontSize: '16px' }}>
                {net?.router_load ?? '--'} · {net?.router_mem_pct ?? 0}%
              </div>
              <div className="tile-meta tabular">
                {net?.devices ?? 0} 台局域网设备
              </div>
            </div>
          </div>
        </div>

        {/* Quick Recovery Actions */}
        <div>
          <div className="sheet-section-title">快捷操作</div>
          <div className="btn-grid">
            <GlassButton
              variant="filled"
              size="md"
              onClick={() => {
                onTriggerVoice();
                onClose();
              }}
              icon={<Mic size={16} />}
            >
              唤醒 {mascotName} 对话
            </GlassButton>
            <GlassButton
              variant="glass"
              size="md"
              onClick={() => {
                onAction('reload');
                onClose();
              }}
              icon={<RefreshCw size={16} />}
            >
              刷新 LX04 页面
            </GlassButton>
          </div>
        </div>
      </div>
    </GlassSheet>
  );
}
