import { useMemo, useState } from 'react';
import { GlassInput, GlassSegmented } from '@zakisheriff/liquid-glass';
import { CheckCircle2, History, XCircle } from 'lucide-react';
import type { HistoryItem } from '../types';

interface HistoryTabProps {
  items: HistoryItem[];
}

type FilterKind = 'all' | 'voice' | 'admin';
const FILTER_OPTIONS: FilterKind[] = ['all', 'voice', 'admin'];

function isVoiceSource(source: string): boolean {
  return source.startsWith('voice');
}

export function HistoryTab({ items }: HistoryTabProps) {
  const [query, setQuery] = useState('');
  const [filterIdx, setFilterIdx] = useState(0);

  const filtered = useMemo(() => {
    const kind = FILTER_OPTIONS[filterIdx];
    const q = query.trim().toLowerCase();
    return items.filter((it) => {
      if (kind === 'voice' && !isVoiceSource(it.source)) return false;
      if (kind === 'admin' && isVoiceSource(it.source)) return false;
      if (!q) return true;
      return (
        it.prompt.toLowerCase().includes(q) ||
        it.reply.toLowerCase().includes(q) ||
        it.source.toLowerCase().includes(q)
      );
    });
  }, [items, filterIdx, query]);

  return (
    <section className="content-card">
      <div className="card-head">
        <div className="card-title-group">
          <span className="card-icon">
            <History size={16} />
          </span>
          <div>
            <h2 className="card-title">最近对话记录</h2>
            <div className="card-sub tabular">共 {items.length} 条 · 当前显示 {filtered.length} 条</div>
          </div>
        </div>
      </div>

      <div className="hist-toolbar">
        <div className="hist-search-wrap">
          <GlassInput
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onClear={() => setQuery('')}
            placeholder="搜索提问、回复或来源…"
            aria-label="搜索对话记录"
          />
        </div>
        <GlassSegmented
          options={['全部', '语音', '后台']}
          value={filterIdx}
          size="sm"
          onChange={setFilterIdx}
          aria-label="筛选来源"
        />
      </div>

      <div className="hist-list">
        {filtered.length === 0 ? (
          <div className="empty-state">
            {items.length === 0 ? '暂无对话记录' : '没有符合条件的记录'}
          </div>
        ) : (
          filtered.map((it, idx) => (
            <article className="hist-item" key={`${it.date}-${it.time}-${idx}`}>
              <div className="hist-meta tabular">
                <span>
                  {it.date} {it.time}
                </span>
                <span className={`chip ${isVoiceSource(it.source) ? 'accent' : ''}`}>
                  {it.source}
                </span>
                <span>{it.elapsed_s}s</span>
                {it.ok ? (
                  <span className="chip ok" style={{ padding: '2px 8px' }}>
                    <CheckCircle2 size={12} /> 成功
                  </span>
                ) : (
                  <span className="chip danger" style={{ padding: '2px 8px' }}>
                    <XCircle size={12} /> 失败
                  </span>
                )}
              </div>
              <div className="hist-q">问：{it.prompt}</div>
              <div className="hist-a">答：{it.reply}</div>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
