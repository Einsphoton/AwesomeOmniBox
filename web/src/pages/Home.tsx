import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock3, Play, Plus, Radio, Sparkles } from 'lucide-react';
import type { AggregatedHome, HistoryItem } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import Hero from '../components/Hero';
import ExploreBar from '../components/ExploreBar';
import Poster from '../components/Poster';
import Row from '../components/Rail';
import SmartImage from '../components/SmartImage';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';
import { formatRelative, progressPercent } from '../lib/format';

function HistoryCard({ item }: { item: HistoryItem }) {
  const params = new URLSearchParams({
    source: item.sourceId,
    id: item.vodId,
    playId: item.playId,
    name: item.vodName,
    ep: item.episodeName,
    si: String(item.sourceIndex),
    ei: String(item.episodeIndex),
  });
  return (
    <Link to={`/watch?${params.toString()}`} className="history-card">
      <div className="history-card__art">
        <SmartImage src={item.vodPic} alt={item.vodName} fallbackSeed={item.vodName} />
        <span className="history-card__play">
          <Play size={18} fill="currentColor" />
        </span>
        <span className="history-card__progress">
          <i style={{ width: `${progressPercent(item.position, item.duration)}%` }} />
        </span>
      </div>
      <strong>{item.vodName}</strong>
      <span>
        {item.episodeName} · {formatRelative(item.updatedAt)}
      </span>
    </Link>
  );
}

export default function HomePage() {
  const { sources, booting, notify } = useApp();
  const [home, setHome] = useState<AggregatedHome | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const [nextHome, nextHistory] = await Promise.all([api.home(), api.history().catch(() => ({ items: [] }))]);
        if (!alive) return;
        setHome(nextHome);
        setHistory(nextHistory.items.slice(0, 10));
        setError('');
      } catch (caught) {
        if (!alive) return;
        setError((caught as Error).message);
        notify((caught as Error).message, 'error');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [notify, reload]);

  const refresh = async () => {
    setLoading(true);
    try {
      const next = await api.home(undefined, true);
      setHome(next);
      notify('已刷新全部片源', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  };

  if (loading && !home) {
    return (
      <div className="home-skeleton">
        <div className="skeleton skeleton--hero" />
        <div className="skeleton-row">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="skeleton skeleton--poster" />
          ))}
        </div>
        <Spinner label="正在唤醒片源…" />
      </div>
    );
  }

  if (error && !home) {
    return (
      <Empty
        icon={<Radio size={26} />}
        title="暂时连不上 Hub"
        description={error}
        action={{ label: '重试', onClick: () => setReload((value) => value + 1) }}
      />
    );
  }

  const sections = home?.sections.filter((section) => !section.error && section.data.list.length > 0) ?? [];

  return (
    <div className="home">
      {home && home.featured.length > 0 ? (
        <Hero
          items={home.featured}
          stats={{
            sources: sources.filter((source) => source.enabled).length,
            titles: sections.reduce((sum, section) => sum + section.data.list.length, 0),
          }}
        />
      ) : (
        <div className="home__fallback-hero">
          <span><Sparkles size={16} /> AURORA</span>
          <h1>把散落的片源，收进一束光。</h1>
          <p>添加一个片源仓库，极光会把首页、分类、搜索与播放整理成同一种体验。</p>
          <Link to="/settings" className="btn btn--primary">
            <Plus size={17} /> 添加第一个片源
          </Link>
        </div>
      )}

      <div className="home__body">
        {sections.length > 0 && <ExploreBar sections={sections} />}

        {history.length > 0 && (
          <Row title="继续观看" eyebrow="CONTINUE WATCHING" moreHref="/library" moreLabel="全部记录">
            {history.map((item) => (
              <HistoryCard key={item.key} item={item} />
            ))}
          </Row>
        )}

        {sections.map((section, index) => (
          <Row
            key={section.source.id}
            title={section.source.name}
            eyebrow={`${String(index + 1).padStart(2, '0')} / ${section.source.group}`}
            moreHref={`/browse/${encodeURIComponent(section.source.id)}`}
            moreLabel="进入片源"
          >
            {section.data.list.slice(0, 18).map((vod, itemIndex) => (
              <Poster key={`${vod.source_id}-${vod.vod_id}-${itemIndex}`} vod={vod} rank={index === 0 ? itemIndex + 1 : undefined} />
            ))}
          </Row>
        ))}

        {sections.length === 0 && (
          <Empty
            icon={<Sparkles size={26} />}
            title={sources.length === 0 ? '还没有片源' : '片源暂时没有返回内容'}
            description={
              sources.length === 0
                ? '前往设置导入 OmniBox 爬虫脚本，或者先体验内置示例源。'
                : '片源可能正在维护、被目标站点限流，或需要配置环境变量。可以到设置里逐个测试。'
            }
            action={{ label: '管理片源', to: '/settings' }}
          />
        )}

        <footer className="home__foot">
          <div>
            <span className="brand__beam" />
            <strong>{home ? 'Aurora Hub' : 'Aurora'}</strong>
          </div>
          <p>{sections.length} 条来源 · 数据实时聚合 · 尊重每一份片源的劳动</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={refresh}>
            <Clock3 size={14} /> 刷新
          </button>
        </footer>
      </div>
    </div>
  );
}
