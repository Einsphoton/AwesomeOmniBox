import { NavLink } from 'react-router-dom';
import { Compass, Home, Library, Search, Settings } from 'lucide-react';

const ITEMS = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/browse', label: '浏览', icon: Compass },
  { to: '/search', label: '搜索', icon: Search },
  { to: '/library', label: '片库', icon: Library },
  { to: '/settings', label: '设置', icon: Settings },
];

export default function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="移动端导航">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `bottom-nav__item${isActive ? ' is-active' : ''}`}
          >
            <Icon size={20} strokeWidth={1.9} />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
