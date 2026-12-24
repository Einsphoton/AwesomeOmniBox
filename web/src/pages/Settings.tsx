import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, CircleAlert, CloudDownload, Database, FlaskConical, Globe2,
  KeyRound, Link2, Loader2, Plus, RefreshCw, Search, Server, Settings2, ShieldCheck, Sparkles,
  Trash2, Wifi,
} from 'lucide-react';
import type { CatalogResult, PublicSettings, SourceInfo } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import Modal from '../components/Modal';

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={checked ? 'switch is-on' : 'switch'}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function SourceRow({
  source,
  busy,
  onToggle,
  onIndex,
  onProbe,
  onEnv,
  onRefresh,
  onDelete,
  onMove,
  isFirst,
  isLast,
}: {
  source: SourceInfo;
  busy: string;
  onToggle: (value: boolean) => void;
  onIndex: (value: boolean) => void;
  onProbe: () => void;
  onEnv: () => void;
  onRefresh: () => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const isBusy = busy === source.id;
  return (
    <article className={source.enabled ? 'source-row' : 'source-row is-disabled'}>
      <div className="source-row__avatar">{source.name.slice(0, 1)}</div>
      <div className="source-row__main">
        <div className="source-row__title">
          <strong>{source.name}</strong>
          <span className="source-row__version">v{source.version}</span>
          {source.builtin && <span className="tag tag--gold">内置</span>}
          {source.indexs && <span className="tag">聚合搜索</span>}
          {source.push && <span className="tag">推送</span>}
        </div>
        <div className="source-row__meta">
          <span>{source.group}</span>
          {source.repoPath && <span title={source.repoPath}>{source.repoPath}</span>}
          {source.dependencies.length > 0 && <span>依赖 {source.dependencies.join(', ')}</span>}
        </div>
        <div className={source.status?.ok === false ? 'source-row__status is-bad' : 'source-row__status'}>
          {isBusy ? (
            <><Loader2 size={12} className="spin" /> 正在执行…</>
          ) : source.status ? (
            <>
              <span className={source.status.ok ? 'status-dot status-dot--ok' : 'status-dot status-dot--err'} />
              {source.status.message}
              {source.status.latencyMs ? ` · ${source.status.latencyMs}ms` : ''}
            </>
          ) : (
            <><span className="status-dot" /> 尚未测试</>
          )}
        </div>
      </div>

      <div className="source-row__switches">
        <label>
          <span>启用</span>
          <Switch checked={source.enabled} onChange={onToggle} label={`启用 ${source.name}`} />
        </label>
        <label>
          <span>聚合搜索</span>
          <Switch checked={source.indexs} onChange={onIndex} label={`${source.name} 参与聚合搜索`} />
        </label>
      </div>

      <div className="source-row__actions">
        <button type="button" className="icon-btn" onClick={onProbe} title="测试首页" disabled={isBusy}>
          <FlaskConical size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={onEnv} title="环境变量">
          <KeyRound size={16} />
        </button>
        {(source.scriptUrl || (source.repo && source.repoPath)) && (
          <button type="button" className="icon-btn" onClick={onRefresh} title="从远端更新" disabled={isBusy}>
            <RefreshCw size={16} />
          </button>
        )}
        <button type="button" className="icon-btn" onClick={() => onMove(-1)} title="上移" disabled={isFirst}>
          <ArrowUp size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={() => onMove(1)} title="下移" disabled={isLast}>
          <ArrowDown size={16} />
        </button>
        <button type="button" className="icon-btn icon-btn--danger" onClick={onDelete} title="删除" disabled={source.builtin}>
          <Trash2 size={16} />
        </button>
      </div>
    </article>
  );
}

export default function SettingsPage() {
  const { settings, sources, health, notify, refreshSources, refreshHealth, patchSettings } = useApp();
  const [tab, setTab] = useState<'sources' | 'playback' | 'about'>('sources');
  const [busy, setBusy] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [envSource, setEnvSource] = useState<SourceInfo | null>(null);
  const [stats, setStats] = useState<any>(null);

  const [siteName, setSiteName] = useState(settings.siteName);
  const [tagline, setTagline] = useState(settings.tagline);

  useEffect(() => {
    setSiteName(settings.siteName);
    setTagline(settings.tagline);
  }, [settings.siteName, settings.tagline]);

  useEffect(() => {
    if (tab !== 'about') return;
    api.stats().then(setStats).catch(() => undefined);
  }, [tab]);

  const sorted = useMemo(() => [...sources].sort((a, b) => a.order - b.order), [sources]);

  const update = async (id: string, patch: Record<string, unknown>, message: string) => {
    try {
      await api.patchSource(id, patch);
      await refreshSources();
      notify(message, 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const probe = async (source: SourceInfo) => {
    setBusy(source.id);
    try {
      const result = await api.probeSource(source.id);
      await refreshSources();
      notify(result.ok ? `${source.name}：${result.message}` : `${source.name} 失败：${result.message}`, result.ok ? 'success' : 'error');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const refresh = async (source: SourceInfo) => {
    setBusy(source.id);
    try {
      const next = await api.refreshSource(source.id);
      await refreshSources();
      notify(`${next.name} 已更新到 v${next.version}`, 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const updateScripts = async () => {
    setBusy('__update_all__');
    try {
      const result = await api.updateSources(true);
      await refreshSources();
      const detail = result.updated > 0
        ? `已更新 ${result.updated} 个脚本`
        : '所有脚本都已是最新';
      notify(`${detail}${result.failed ? `，${result.failed} 个失败` : ''}`, result.failed ? 'error' : 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setBusy('');
    }
  };

  const remove = async (source: SourceInfo) => {
    if (!window.confirm(`删除片源「${source.name}」？脚本缓存会被移除，观看记录与收藏也会一并清理。`)) return;
    try {
      await api.deleteSource(source.id);
      await refreshSources();
      notify('片源已删除', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const move = async (source: SourceInfo, direction: -1 | 1) => {
    const index = sorted.findIndex((item) => item.id === source.id);
    const target = index + direction;
    if (target < 0 || target >= sorted.length) return;
    const next = [...sorted];
    [next[index], next[target]] = [next[target], next[index]];
    try {
      await api.reorderSources(next.map((item) => item.id));
      await refreshSources();
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const saveSite = async () => {
    try {
      await patchSettings({ siteName: siteName.trim() || '极光影视', tagline: tagline.trim() });
      notify('站点信息已保存', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const setPlayback = async (patch: Partial<PublicSettings['playback']>) => {
    try {
      await patchSettings({ playback: { ...settings.playback, ...patch } });
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  return (
    <div className="settings">
      <header className="page-head">
        <div>
          <span className="eyebrow">CONTROL ROOM</span>
          <h1>设置与片源</h1>
          <p>管理 OmniBox 兼容脚本、站点环境变量，以及播放器的默认行为。</p>
        </div>
        <div className="settings__health">
          <span className={health ? 'status-dot status-dot--ok' : 'status-dot status-dot--err'} />
          <div>
            <strong>{health ? 'Hub 运行中' : '未连接'}</strong>
            <small>{health ? `${health.platform} · ${health.uptimeSec}s` : '检查服务状态'}</small>
          </div>
        </div>
      </header>

      <nav className="settings__tabs">
        <button type="button" className={tab === 'sources' ? 'is-active' : ''} onClick={() => setTab('sources')}>
          <Database size={16} /> 片源 <span>{sources.length}</span>
        </button>
        <button type="button" className={tab === 'playback' ? 'is-active' : ''} onClick={() => setTab('playback')}>
          <Settings2 size={16} /> 播放与外观
        </button>
        <button type="button" className={tab === 'about' ? 'is-active' : ''} onClick={() => setTab('about')}>
          <Server size={16} /> 关于 Hub
        </button>
      </nav>

      {tab === 'sources' && (
        <section className="settings__section">
          <div className="settings__toolbar">
            <div>
              <h2>已配置片源</h2>
              <p>脚本来自你选择的仓库；Aurora 负责执行、聚合与缓存，不修改脚本逻辑。</p>
            </div>
            <div className="settings__toolbar-actions">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => { void refreshSources(); void refreshHealth(); }}>
                <RefreshCw size={14} /> 刷新列表
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={updateScripts} disabled={busy === '__update_all__'}>
                {busy === '__update_all__' ? <Loader2 size={14} className="spin" /> : <CloudDownload size={14} />} 检查脚本更新
              </button>
              <button type="button" className="btn btn--primary btn--sm" onClick={() => setAddOpen(true)}>
                <Plus size={15} /> 添加片源
              </button>
            </div>
          </div>

          <div className="source-list">
            {sorted.map((source, index) => (
              <SourceRow
                key={source.id}
                source={source}
                busy={busy}
                onToggle={(value) => update(source.id, { enabled: value }, value ? '已启用片源' : '已停用片源')}
                onIndex={(value) => update(source.id, { indexs: value }, value ? '已加入聚合搜索' : '已移出聚合搜索')}
                onProbe={() => probe(source)}
                onEnv={() => setEnvSource(source)}
                onRefresh={() => refresh(source)}
                onDelete={() => remove(source)}
                onMove={(direction) => move(source, direction)}
                isFirst={index === 0}
                isLast={index === sorted.length - 1}
              />
            ))}
            {sorted.length === 0 && (
              <div className="settings__empty">
                <Sparkles size={22} />
                <h3>还没有片源</h3>
                <p>从 Silent1566/OmniBox-Spider 导入，或粘贴一个脚本链接。</p>
                <button type="button" className="btn btn--primary btn--sm" onClick={() => setAddOpen(true)}>
                  <Plus size={15} /> 添加片源
                </button>
              </div>
            )}
          </div>

          <div className="info-strip">
            <ShieldCheck size={17} />
            <div>
              <strong>兼容说明</strong>
              <span>
                支持 OmniBox 脚本的 <code>home / category / detail / search / play</code> 与 <code>omnibox_sdk</code> 常用能力。
                网盘类脚本的深度目录能力取决于服务端 Pan Provider，当前对未实现能力会安全降级。
              </span>
            </div>
          </div>
        </section>
      )}

      {tab === 'playback' && (
        <section className="settings__section settings__grid2">
          <div className="card">
            <div className="card__head">
              <div>
                <h2>站点信息</h2>
                <p>显示在侧边栏与页面标题中。</p>
              </div>
              <Globe2 size={18} />
            </div>
            <label className="field">
              <span>站点名称</span>
              <input value={siteName} onChange={(event) => setSiteName(event.target.value)} maxLength={40} />
            </label>
            <label className="field">
              <span>副标题</span>
              <input value={tagline} onChange={(event) => setTagline(event.target.value)} maxLength={120} />
            </label>
            <button type="button" className="btn btn--primary btn--sm" onClick={saveSite}>
              <Check size={15} /> 保存
            </button>
          </div>

          <div className="card">
            <div className="card__head">
              <div>
                <h2>播放行为</h2>
                <p>作用于网页端；Android 端有独立的播放器设置。</p>
              </div>
              <Wifi size={18} />
            </div>
            <div className="setting-line">
              <div><strong>通过 Hub 代理播放</strong><span>携带 Referer/UA，绕过 CORS 与防盗链</span></div>
              <Switch checked={settings.playback.preferProxy} onChange={(value) => setPlayback({ preferProxy: value })} label="代理播放" />
            </div>
            <div className="setting-line">
              <div><strong>自动连播</strong><span>当前集结束后自动进入下一集</span></div>
              <Switch checked={settings.playback.autoPlayNext} onChange={(value) => setPlayback({ autoPlayNext: value })} label="自动连播" />
            </div>
            <div className="setting-line">
              <div><strong>记录播放进度</strong><span>每 5 秒写入一次，跨设备共享</span></div>
              <Switch checked={settings.playback.rememberProgress} onChange={(value) => setPlayback({ rememberProgress: value })} label="记录进度" />
            </div>
            <div className="setting-line">
              <div><strong>快进 / 快退步长</strong><span>键盘方向键与遥控器使用</span></div>
              <select
                value={settings.playback.seekStep}
                onChange={(event) => setPlayback({ seekStep: Number(event.target.value) })}
              >
                {[5, 10, 15, 30].map((value) => <option key={value} value={value}>{value} 秒</option>)}
              </select>
            </div>
          </div>

          <div className="card">
            <div className="card__head">
              <div>
                <h2>外观</h2>
                <p>极光默认使用低亮度影院风格。</p>
              </div>
              <Sparkles size={18} />
            </div>
            <div className="setting-line">
              <div><strong>代理封面图片</strong><span>解决部分站点图片防盗链</span></div>
              <Switch checked={settings.imageProxy} onChange={(value) => patchSettings({ imageProxy: value })} label="代理图片" />
            </div>
            <div className="setting-line">
              <div><strong>氛围光</strong><span>用封面颜色渲染详情页背景</span></div>
              <Switch checked={settings.ambientLight} onChange={(value) => patchSettings({ ambientLight: value })} label="氛围光" />
            </div>
            <div className="setting-line">
              <div><strong>自动更新片源脚本</strong><span>每 6 小时检查内置与已导入脚本，保留你的启用与变量设置</span></div>
              <Switch checked={settings.autoUpdateSources} onChange={(value) => patchSettings({ autoUpdateSources: value })} label="自动更新片源脚本" />
            </div>
          </div>
        </section>
      )}

      {tab === 'about' && (
        <section className="settings__section settings__grid2">
          <div className="card about-card">
            <span className="about-card__mark">✦</span>
            <h2>Aurora Hub</h2>
            <p>一个从零实现的影视聚合服务与多端客户端。OmniBox 兼容层是重新实现的运行时，不是对闭源应用的封装。</p>
            <div className="about-card__meta">
              <span><Server size={14} /> 版本 v{health?.version || '1.0.0'}</span>
              <span><Database size={14} /> {health?.sources ?? 0} 个片源</span>
              <span><Wifi size={14} /> {health?.platform || '—'}</span>
            </div>
          </div>

          <div className="card">
            <div className="card__head"><div><h2>运行状态</h2><p>来自 /api/health 与 /api/stats</p></div><RefreshCw size={17} /></div>
            <dl className="kv">
              <div><dt>引擎</dt><dd>{health?.engine === 'inline' ? 'Inline VM' : 'Node 子进程'}</dd></div>
              <div><dt>运行时长</dt><dd>{health ? `${Math.floor(health.uptimeSec / 60)} 分 ${health.uptimeSec % 60} 秒` : '—'}</dd></div>
              <div><dt>启用片源</dt><dd>{health?.enabledSources ?? 0} / {health?.sources ?? 0}</dd></div>
              <div><dt>缓存文件</dt><dd>{stats?.cacheFiles ?? '—'}</dd></div>
              <div><dt>数据目录</dt><dd className="mono">{stats?.dataDir || '—'}</dd></div>
            </dl>
          </div>

          <div className="card">
            <div className="card__head"><div><h2>脚本兼容性</h2><p>按官方公开接口重新实现</p></div><FlaskConical size={17} /></div>
            <ul className="checklist">
              <li><Check size={14} /> require('omnibox_sdk') / require('spider_runner')</li>
              <li><Check size={14} /> home / category / detail / search / play</li>
              <li><Check size={14} /> request / log / getEnv / cache</li>
              <li><Check size={14} /> @name / @version / @indexs / @push / @dependencies</li>
              <li><CircleAlert size={14} /> 网盘深度目录、嗅探与刮削为可插拔能力</li>
            </ul>
          </div>

          <div className="card">
            <div className="card__head"><div><h2>免责声明</h2><p>请遵守当地法律法规</p></div><ShieldCheck size={17} /></div>
            <p className="about-disclaimer">
              Aurora 本身不存储、不转码、不分发任何影片。所有元数据与播放地址均来自你自行配置的第三方爬虫脚本。
              请仅将本项目用于学习、研究与自有媒体的管理，并尊重内容版权。
            </p>
          </div>
        </section>
      )}

      <AddSourceModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onImported={async (result) => {
          await refreshSources();
          await refreshHealth();
          setAddOpen(false);
          notify(`导入完成：新增 ${result.added}，更新 ${result.updated}${result.skipped ? `，跳过 ${result.skipped}` : ''}`, 'success');
        }}
      />

      <EnvModal
        source={envSource}
        onClose={() => setEnvSource(null)}
        onSaved={async () => {
          setEnvSource(null);
          await refreshSources();
          notify('环境变量已保存', 'success');
        }}
      />
    </div>
  );
}

function AddSourceModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (result: { added: number; updated: number; skipped: number }) => Promise<void>;
}) {
  const { notify } = useApp();
  const [mode, setMode] = useState<'repo' | 'url'>('repo');
  const [repo, setRepo] = useState('Silent1566/OmniBox-Spider');
  const [scan, setScan] = useState<CatalogResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [group, setGroup] = useState('all');
  const [importing, setImporting] = useState(false);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [inlineError, setInlineError] = useState('');

  useEffect(() => {
    if (!open) {
      setScan(null);
      setSelected(new Set());
      setFilter('');
      setGroup('all');
      setInlineError('');
    }
  }, [open]);

  const groups = useMemo(() => {
    const set = new Set((scan?.scripts || []).map((item) => item.group));
    return ['all', ...Array.from(set)];
  }, [scan]);

  const filtered = useMemo(() => {
    const keyword = filter.trim().toLowerCase();
    return (scan?.scripts || []).filter((item) => {
      if (group !== 'all' && item.group !== group) return false;
      if (!keyword) return true;
      return `${item.name} ${item.path} ${item.description || ''}`.toLowerCase().includes(keyword);
    });
  }, [scan, filter, group]);

  const doScan = async () => {
    if (!repo.trim()) return;
    setScanning(true);
    setInlineError('');
    try {
      const result = await api.scanRepo(repo.trim());
      setScan(result);
      setSelected(new Set(result.scripts.map((item) => item.path)));
      notify(`扫描到 ${result.scripts.length} 个脚本`, 'success');
    } catch (caught) {
      setInlineError((caught as Error).message);
    } finally {
      setScanning(false);
    }
  };

  const toggle = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const doImport = async () => {
    if (selected.size === 0) return;
    setImporting(true);
    try {
      const result = await api.importRepo(repo.trim(), Array.from(selected));
      await onImported(result);
    } catch (caught) {
      setInlineError((caught as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const importUrl = async () => {
    if (!url.trim()) return;
    setImporting(true);
    try {
      const result = await api.importUrl(url.trim(), name.trim() || undefined, '自定义');
      await onImported(result);
    } catch (caught) {
      setInlineError((caught as Error).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      title="添加片源"
      subtitle="从 OmniBox 兼容仓库导入脚本，或粘贴单个脚本 / 清单链接"
      onClose={onClose}
      width="lg"
      footer={
        mode === 'repo' ? (
          <>
            <span className="modal__count">已选 {selected.size} / {scan?.scripts.length || 0}</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>取消</button>
            <button type="button" className="btn btn--primary btn--sm" onClick={doImport} disabled={importing || selected.size === 0}>
              {importing ? <Loader2 size={15} className="spin" /> : <CloudDownload size={15} />} 导入所选
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>取消</button>
            <button type="button" className="btn btn--primary btn--sm" onClick={importUrl} disabled={importing || !url.trim()}>
              {importing ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />} 导入
            </button>
          </>
        )
      }
    >
      <div className="segmented">
        <button type="button" className={mode === 'repo' ? 'is-active' : ''} onClick={() => setMode('repo')}>
          <Database size={15} /> 仓库导入
        </button>
        <button type="button" className={mode === 'url' ? 'is-active' : ''} onClick={() => setMode('url')}>
          <Link2 size={15} /> 脚本 / 清单链接
        </button>
      </div>

      {inlineError && <div className="inline-error"><CircleAlert size={15} /> {inlineError}</div>}

      {mode === 'repo' ? (
        <>
          <div className="repo-input">
            <input
              value={repo}
              onChange={(event) => setRepo(event.target.value)}
              placeholder="owner/repo 或 GitHub 仓库地址"
            />
            <button type="button" className="btn btn--primary btn--sm" onClick={doScan} disabled={scanning}>
              {scanning ? <Loader2 size={15} className="spin" /> : <Search size={15} />} 扫描
            </button>
          </div>
          <p className="hint">
            默认使用 <code>Silent1566/OmniBox-Spider</code>。扫描会下载仓库压缩包并解析脚本头注释，不会执行任何代码。
          </p>

          {scan && (
            <>
              <div className="catalog-tools">
                <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="按名称 / 路径筛选…" />
                <select value={group} onChange={(event) => setGroup(event.target.value)}>
                  {groups.map((item) => <option key={item} value={item}>{item === 'all' ? '全部分组' : item}</option>)}
                </select>
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setSelected(new Set(filtered.map((item) => item.path)))}
                >
                  全选当前
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSelected(new Set())}>
                  清空
                </button>
              </div>
              <div className="catalog-list">
                {filtered.map((item) => (
                  <label key={item.path} className={selected.has(item.path) ? 'catalog-item is-selected' : 'catalog-item'}>
                    <input type="checkbox" checked={selected.has(item.path)} onChange={() => toggle(item.path)} />
                    <div className="catalog-item__body">
                      <div>
                        <strong>{item.name}</strong>
                        <span>v{item.version}</span>
                        {item.indexs && <span className="tag">搜</span>}
                      </div>
                      <small>{item.path}</small>
                    </div>
                  </label>
                ))}
                {filtered.length === 0 && <p className="hint">没有匹配的脚本。</p>}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          <label className="field">
            <span>脚本 / 清单 URL</span>
            <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/spider.js 或 manifest.json" />
          </label>
          <label className="field">
            <span>显示名称（可选）</span>
            <input value={name} onChange={(event) => setName(event.target.value)} placeholder="留空则读取脚本 @name" />
          </label>
          <p className="hint">
            支持单个 <code>.js</code> 脚本，或返回 <code>[{'{'}"name","url"{'}'}]</code> / <code>{'{'}"scripts":[...]{'}'}</code> 的 JSON 清单。
            脚本会被缓存到 Hub 的数据目录。
          </p>
        </>
      )}
    </Modal>
  );
}

function EnvModal({
  source,
  onClose,
  onSaved,
}: {
  source: SourceInfo | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [rows, setRows] = useState<Array<{ key: string; value: string }>>([]);
  const [saving, setSaving] = useState(false);
  const { notify } = useApp();

  useEffect(() => {
    if (!source) return;
    const entries = Object.entries(source.env || {});
    setRows(entries.length > 0 ? entries.map(([key, value]) => ({ key, value })) : [{ key: '', value: '' }]);
  }, [source]);

  if (!source) return null;

  const save = async () => {
    setSaving(true);
    try {
      const env = Object.fromEntries(
        rows.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value.trim()]),
      );
      await api.patchSource(source.id, { env });
      await onSaved();
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={Boolean(source)}
      title={`${source.name} · 环境变量`}
      subtitle="以 process.env 的形式注入到脚本进程；不会写入脚本文件"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>取消</button>
          <button type="button" className="btn btn--primary btn--sm" onClick={save} disabled={saving}>
            {saving ? <Loader2 size={15} className="spin" /> : <Check size={15} />} 保存
          </button>
        </>
      }
    >
      <div className="env-editor">
        {rows.map((row, index) => (
          <div key={index} className="env-row">
            <input
              value={row.key}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], key: event.target.value };
                setRows(next);
              }}
              placeholder="SITE_API"
            />
            <input
              value={row.value}
              onChange={(event) => {
                const next = [...rows];
                next[index] = { ...next[index], value: event.target.value };
                setRows(next);
              }}
              placeholder="https://example.com/api.php/provide/vod"
            />
            <button type="button" className="icon-btn icon-btn--danger" onClick={() => setRows(rows.filter((_, i) => i !== index))} aria-label="删除">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setRows([...rows, { key: '', value: '' }])}>
          <Plus size={14} /> 添加变量
        </button>
      </div>
      <div className="env-presets">
        <span>常用键：</span>
        {['SITE_API', 'DANMU_API', 'DRIVE_ORDER', 'PANCHECK_API', 'EMBY_HOST'].map((key) => (
          <button key={key} type="button" onClick={() => setRows([...rows, { key, value: '' }])}>{key}</button>
        ))}
      </div>
      <p className="hint">修改后建议点一次「测试」，确认首页能正常返回。</p>
    </Modal>
  );
}
