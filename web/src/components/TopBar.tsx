import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Command, Search } from 'lucide-react';
import Brand from './Brand';
import { useApp } from '../context/AppContext';

export default function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { online } = useApp();
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(location.pathname === '/search' ? new URLSearchParams(location.search).get('q') || '' : '');
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName || '');
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') || (event.key === '/' && !typing)) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <header className="topbar">
      <Brand />
      <nav className="topbar__nav" aria-label="主导航">
        <NavLink to="/" end>首页</NavLink>
        <NavLink to="/browse">浏览</NavLink>
        <NavLink to="/library">片库</NavLink>
        <NavLink to="/settings">设置</NavLink>
      </nav>
      <form className="searchbox" onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) navigate(`/search?q=${encodeURIComponent(value.trim())}`);
      }} role="search">
        <Search size={17} className="searchbox__icon" />
        <input ref={inputRef} value={value} onChange={(event) => setValue(event.target.value)}
          placeholder="搜索电影、剧集、动漫" aria-label="搜索" />
        <span className="searchbox__hint"><Command size={11} />K</span>
      </form>
      <span className={online ? 'topbar__status is-online' : 'topbar__status'}><span className="dot" />{online ? 'Hub 在线' : '正在连接'}</span>
    </header>
  );
}
