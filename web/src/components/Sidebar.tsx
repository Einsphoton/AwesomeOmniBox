import { NavLink } from 'react-router-dom';
import { Compass, Film, Home, Library, Search, Settings, SlidersHorizontal } from 'lucide-react';
import Brand from './Brand';
import { useApp } from '../context/AppContext';

const NAV = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/search', label: '搜索', icon: Search },
  { to: '/library', label: '我的片库', icon: Library },
  { to: '/settings', label: '设置与片源', icon: Settings },
];

export default function Sidebar() {
  const { sources, health, online } = useApp();
  const enabled = sources.filter((source) => source.enabled).slice(0, 7);

  return (
    <aside className="sidebar">
      <div className="sidebar__head">
        <Brand />
        <p className="sidebar__tagline">把散落的片源，收进一束光。</p>
      </div>

      <nav className="sidebar__nav" aria-label="主导航">
        {NAV.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
            >
              <Icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar__sources">
        <div className="sidebar__label">
          <span>片源</span>
          <NavLink to="/settings" aria-label="管理片源">
            <SlidersHorizontal size={13} />
          </NavLink>
        </div>
        <div className="source-nav">
          {enabled.map((source) => (
            <NavLink key={source.id} to={`/browse/${encodeURIComponent(source.id)}`} className="source-nav__item">
              <span className="source-nav__dot" />
              <span className="source-nav__name">{source.name}</span>
              <span className="source-nav__count">{source.group.split(' / ').pop()}</span>
            </NavLink>
          ))}
          {enabled.length === 0 && (
            <NavLink to="/settings" className="source-nav__empty">
              还没有启用的片源，去添加 →
            </NavLink>
          )}
        </div>
      </div>

      <div className="sidebar__foot">
        <div className="server-pill">
          <span className={online ? 'status-dot status-dot--ok' : 'status-dot status-dot--err'} />
          <div>
            <strong>{online ? 'Hub 在线' : 'Hub 离线'}</strong>
            <small>
              {health ? `v${health.version} · ${health.engine === 'inline' ? '本地引擎' : '进程引擎'}` : '正在连接…'}
            </small>
          </div>
          <Film size={15} />
        </div>
        <div className="sidebar__meta">
          <span>{sources.filter((source) => source.enabled).length} 个片源</span>
          <span>WEB · 桌面端</span>
        </div>
      </div>
    </aside>
  );
}
