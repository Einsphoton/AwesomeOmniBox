import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Clock3, History, Play, Trash2 } from 'lucide-react';
import type { FavoriteItem, HistoryItem } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import SmartImage from '../components/SmartImage';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';
import Poster from '../components/Poster';
import { formatDuration, formatRelative, progressPercent } from '../lib/format';

export default function LibraryPage() {
  const { notify } = useApp();
  const [tab, setTab] = useState<'history' | 'favorites'>('history');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const [h, f] = await Promise.all([api.history(), api.favorites()]);
      setHistory(h.items);
      setFavorites(f.items);
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const clearHistory = async () => {
    if (!window.confirm('清空全部观看记录？此操作不可撤销。')) return;
    try {
      await api.clearHistory();
      setHistory([]);
      notify('观看记录已清空', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const removeFavorite = async (item: FavoriteItem) => {
    try {
      await api.toggleFavorite(item.sourceId, item.vod, item.sourceName);
      setFavorites((prev) => prev.filter((entry) => entry.key !== item.key));
      notify('已从片单移除', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  return (
    <div className="library">
      <header className="page-head">
        <div>
          <span className="eyebrow">YOUR LIBRARY</span>
          <h1>我的片库</h1>
          <p>跨片源的观看进度与收藏，都收在这一页。</p>
        </div>
        <div className="library__count">
          <span><History size={15} /> {history.length} 条记录</span>
          <span><Bookmark size={15} /> {favorites.length} 部收藏</span>
        </div>
      </header>

      <div className="library__tabs">
        <button type="button" className={tab === 'history' ? 'is-active' : ''} onClick={() => setTab('history')}>
          <Clock3 size={16} /> 观看记录
        </button>
        <button type="button" className={tab === 'favorites' ? 'is-active' : ''} onClick={() => setTab('favorites')}>
          <Bookmark size={16} /> 我的片单
        </button>
        <span className="library__spacer" />
        {tab === 'history' && history.length > 0 && (
          <button type="button" className="btn btn--ghost btn--sm" onClick={clearHistory}>
            <Trash2 size={14} /> 清空记录
          </button>
        )}
      </div>

      {loading ? (
        <Spinner label="正在读取片库…" />
      ) : tab === 'history' ? (
        history.length > 0 ? (
          <div className="history-list">
            {history.map((item) => {
              const params = new URLSearchParams({
                source: item.sourceId,
                id: item.vodId,
                playId: item.playId,
                name: item.vodName,
                ep: item.episodeName,
                si: String(item.sourceIndex),
                ei: String(item.episodeIndex),
              });
              const detailUrl = `/title/${encodeURIComponent(item.sourceId)}/${encodeURIComponent(item.vodId)}`;
              return (
                <article key={item.key} className="history-row">
                  <Link to={detailUrl} className="history-row__art">
                    <SmartImage src={item.vodPic} alt={item.vodName} fallbackSeed={item.vodName} />
                    <span>{formatDuration(item.position)} / {formatDuration(item.duration)}</span>
                  </Link>
                  <div className="history-row__body">
                    <Link to={detailUrl}><h3>{item.vodName}</h3></Link>
                    <p>{item.episodeName} · {item.sourceName}</p>
                    <div className="history-row__bar">
                      <i style={{ width: `${progressPercent(item.position, item.duration)}%` }} />
                    </div>
                    <small>更新于 {formatRelative(item.updatedAt)}</small>
                  </div>
                  <Link to={`/watch?${params.toString()}`} className="btn btn--primary btn--sm">
                    <Play size={15} fill="currentColor" /> 继续
                  </Link>
                </article>
              );
            })}
          </div>
        ) : (
          <Empty
            icon={<Clock3 size={26} />}
            title="还没有观看记录"
            description="播放任意内容后，进度会自动保存在这里。"
            action={{ label: '去首页看看', to: '/' }}
          />
        )
      ) : favorites.length > 0 ? (
        <div className="grid grid--posters">
          {favorites.map((item) => (
            <div key={item.key} className="favorite-cell">
              <Poster vod={{ ...item.vod, source_id: item.sourceId, source_name: item.sourceName }} />
              <button type="button" className="favorite-cell__remove" onClick={() => removeFavorite(item)}>
                移除
              </button>
            </div>
          ))}
        </div>
      ) : (
        <Empty
          icon={<Bookmark size={26} />}
          title="片单还是空的"
          description="在详情页点一下「加入片单」，之后就能从这里快速找到。"
          action={{ label: '去首页看看', to: '/' }}
        />
      )}
    </div>
  );
}
