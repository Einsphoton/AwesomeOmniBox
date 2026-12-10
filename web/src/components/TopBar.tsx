import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Command, Search, Sparkles } from 'lucide-react';
import Brand from './Brand';
import { useApp } from '../context/AppContext';

export default function TopBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { settings, online, health } = useApp();
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    setValue(location.pathname === '/search' ? params.get('q') || '' : '');
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && ['INPUT', 'TEXTAREA'].includes(target.tagName);
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      } else if (event.key === '/' && !typing) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const q = value.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <header className="topbar">
      <div className="topbar__mobile">
        <Brand compact />
      </div>

      <form className="searchbox" onSubmit={submit} role="search">
        <Search size={17} className="searchbox__icon" />
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="搜索电影、剧集、动漫…"
          aria-label="搜索"
        />
        <span className="searchbox__hint">
          <Command size={11} />K
        </span>
      </form>

      <div className="topbar__right">
        <span className="topbar__badge">
          <Sparkles size={13} />
          {settings.siteName}
        </span>
        <span className={online ? 'topbar__status is-online' : 'topbar__status'}>
          <span className="dot" />
          {online ? (health?.engine === 'inline' ? '本地引擎' : 'Hub 在线') : '连接中'}
        </span>
        <span className="avatar" aria-hidden="true">极</span>
      </div>
    </header>
  );
}
