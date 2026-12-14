import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import TopBar from './components/TopBar';
import BottomNav from './components/BottomNav';
import Toasts from './components/Toasts';
import HomePage from './pages/Home';
import SearchPage from './pages/Search';
import BrowsePage from './pages/Browse';
import DetailPage from './pages/Detail';
import WatchPage from './pages/Watch';
import LibraryPage from './pages/Library';
import SettingsPage from './pages/Settings';
import { useApp } from './context/AppContext';
import Empty from './components/Empty';
import Spinner from './components/Spinner';
import NotFoundPage from './pages/NotFound';

function BrowseEntry() {
  const { booting, sources } = useApp();
  const source = sources.find((item) => item.enabled && !item.push);
  if (source) return <Navigate replace to={`/browse/${encodeURIComponent(source.id)}`} />;
  if (booting) return <Spinner label="正在读取片源…" />;
  return <Empty title="暂无可浏览的片源" action={{ label: '管理片源', to: '/settings' }} />;
}

export default function App() {
  const location = useLocation();
  const immersive = location.pathname.startsWith('/watch');

  return (
    <div className={immersive ? 'app app--immersive' : 'app'}>
      <div className="app__body">
        {!immersive && <TopBar />}
        <main className={immersive ? 'app__main app__main--immersive' : 'app__main'}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/browse" element={<BrowseEntry />} />
            <Route path="/browse/:sourceId" element={<BrowsePage />} />
            <Route path="/title/:sourceId/:vodId" element={<DetailPage />} />
            <Route path="/watch" element={<WatchPage />} />
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
        {!immersive && <BottomNav />}
      </div>
      <Toasts />
    </div>
  );
}
