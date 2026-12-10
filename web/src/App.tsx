import { Route, Routes, useLocation } from 'react-router-dom';
import Sidebar from './components/Sidebar';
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
import NotFoundPage from './pages/NotFound';

export default function App() {
  const location = useLocation();
  const immersive = location.pathname.startsWith('/watch');

  return (
    <div className={immersive ? 'app app--immersive' : 'app'}>
      {!immersive && <Sidebar />}
      <div className="app__body">
        {!immersive && <TopBar />}
        <main className={immersive ? 'app__main app__main--immersive' : 'app__main'}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/search" element={<SearchPage />} />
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
