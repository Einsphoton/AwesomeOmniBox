import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Search as SearchIcon, Sparkles, Timer, TriangleAlert } from 'lucide-react';
import type { Category, SearchAggregate } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import Poster from '../components/Poster';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';

const RECENT_KEY = 'aurora.recent-searches';

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') || '').trim();
  const { sources } = useApp();
  const [draft, setDraft] = useState(query);
  const [data, setData] = useState<SearchAggregate | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeSource, setActiveSource] = useState('all');
  const [showErrors, setShowErrors] = useState(false);
  const [genre, setGenre] = useState('');
  const [year, setYear] = useState('');
  const [browseCategories, setBrowseCategories] = useState<Category[]>([]);
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => setDraft(query), [query]);

  useEffect(() => {
    if (!query) {
      setData(null);
      setError('');
      return;
    }
    let alive = true;
    setLoading(true);
    setActiveSource('all');
    setGenre('');
    setYear('');
    (async () => {
      try {
        const next = await api.search(query);
        if (!alive) return;
        setData(next);
        setError('');
        setRecent((prev) => {
          const list = [query, ...prev.filter((item) => item !== query)].slice(0, 8);
          localStorage.setItem(RECENT_KEY, JSON.stringify(list));
          return list;
        });
      } catch (caught) {
        if (!alive) return;
        setError((caught as Error).message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [query]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const value = draft.trim();
    if (value) setParams({ q: value });
  };

  const searchable = sources.filter((source) => source.enabled && source.indexs);
  const results = data?.results.filter((item) => item.list.length > 0) ?? [];
  const failures = data?.results.filter((item) => item.error) ?? [];
  const sourceShown = activeSource === 'all' ? results : results.filter((item) => item.sourceId === activeSource);
  const genres = [...new Set(sourceShown.flatMap((item) => item.list.map((vod) => vod.type_name).filter(Boolean) as string[]))].slice(0, 14);
  const years = [...new Set(sourceShown.flatMap((item) => item.list.map((vod) => vod.vod_year).filter(Boolean) as string[]))]
    .sort((a, b) => Number(b) - Number(a))
    .slice(0, 10);
  const shown = sourceShown
    .map((group) => ({
      ...group,
      list: group.list.filter((vod) => (!genre || vod.type_name === genre) && (!year || vod.vod_year === year)),
    }))
    .filter((group) => group.list.length > 0);
  const total = shown.reduce((sum, item) => sum + item.list.length, 0);
  const browseSourceId = activeSource !== 'all' ? activeSource : results[0]?.sourceId || '';

  useEffect(() => {
    if (!browseSourceId) {
      setBrowseCategories([]);
      return;
    }
    let alive = true;
    api.home(browseSourceId, true)
      .then((result) => {
        if (!alive) return;
        setBrowseCategories(result.sections[0]?.data.class || []);
      })
      .catch(() => {
        if (alive) setBrowseCategories([]);
      });
    return () => { alive = false; };
  }, [browseSourceId, query]);

  const sourceChips = useMemo(
    () => [
      { id: 'all', label: '全部片源', count: results.reduce((sum, item) => sum + item.list.length, 0) },
      ...results.map((item) => ({ id: item.sourceId, label: item.sourceName, count: item.list.length })),
    ],
    [results],
  );

  if (!query) {
    return (
      <div className="search-landing">
        <div className="search-landing__hero">
          <span className="eyebrow">OMNI SEARCH / 全站搜索</span>
          <h1>一部片子，<br />所有片源一起找。</h1>
          <p>输入片名，极光会并发询问所有参与聚合搜索的片源，并按来源分组呈现。</p>
          <form className="search-landing__form" onSubmit={submit}>
            <SearchIcon size={20} />
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="例如：沙丘、繁花、进击的巨人"
            />
            <button type="submit" className="btn btn--primary">搜索</button>
          </form>
          {recent.length > 0 && (
            <div className="search-recent">
              <span>最近搜索</span>
              {recent.map((item) => (
                <button key={item} type="button" onClick={() => setParams({ q: item })}>
                  {item}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="search-landing__sources">
          <div className="section-label">
            <Sparkles size={15} />
            参与搜索的片源
            <i>{searchable.length}</i>
          </div>
          <div className="chip-grid">
            {searchable.map((source) => (
              <Link key={source.id} to={`/browse/${encodeURIComponent(source.id)}`} className="source-chip">
                <span className="source-chip__dot" />
                {source.name}
                <small>{source.group}</small>
              </Link>
            ))}
            {searchable.length === 0 && (
              <Empty
                title="还没有参与聚合搜索的片源"
                description="在设置中开启片源的「聚合搜索」开关（脚本头部 @indexs 1），或导入更多采集源。"
                action={{ label: '去设置', to: '/settings' }}
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="search-page">
      <header className="page-head">
        <div>
          <span className="eyebrow">SEARCH RESULTS</span>
          <h1>“{query}”</h1>
          <p>
            {loading
              ? '正在同时询问片源…'
              : data
                ? `${results.length} 个片源命中 · 共 ${data.total} 条 · ${(data.elapsedMs / 1000).toFixed(1)}s`
                : error || ' '}
          </p>
        </div>
        <form className="search-page__again" onSubmit={submit}>
          <SearchIcon size={16} />
          <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="换一个关键词" />
          <button type="submit" className="icon-btn" aria-label="搜索">→</button>
        </form>
      </header>

      {loading && !data ? (
        <div className="search-loading">
          <Spinner label="并发搜索中，先返回的片源会先出现" />
          <div className="grid grid--posters">
            {Array.from({ length: 10 }).map((_, index) => (
              <div key={index} className="skeleton skeleton--poster" />
            ))}
          </div>
        </div>
      ) : error ? (
        <Empty title="搜索失败" description={error} action={{ label: '重试', onClick: () => setParams({ q: query }) }} />
      ) : results.length === 0 ? (
        <Empty
          icon={<SearchIcon size={26} />}
          title="没有找到相关片源"
          description={
            searchable.length === 0
              ? '当前没有开启聚合搜索的片源。到设置里打开片源的「聚合搜索」开关。'
              : '可以换个关键词，或者到设置里检查片源是否需要配置环境变量。'
          }
          action={{ label: '管理片源', to: '/settings' }}
        />
      ) : (
        <>
          <div className="result-tabs">
            {sourceChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className={chip.id === activeSource ? 'is-active' : ''}
                onClick={() => setActiveSource(chip.id)}
              >
                {chip.label}
                <span>{chip.count}</span>
              </button>
            ))}
            <span className="result-tabs__time">
              <Timer size={13} /> {data ? `${(data.elapsedMs / 1000).toFixed(1)}s` : ''}
            </span>
          </div>

          {(genres.length > 0 || years.length > 0 || activeSource !== 'all') && (
          <div className="search-filterbar">
            {genres.length > 0 && (
              <div className="search-filterbar__group">
                <span>类型</span>
                <button type="button" className={!genre ? 'is-active' : ''} onClick={() => setGenre('')}>全部</button>
                {genres.map((item) => (
                  <button key={item} type="button" className={genre === item ? 'is-active' : ''} onClick={() => setGenre(item)}>
                    {item}
                  </button>
                ))}
              </div>
            )}
            {years.length > 0 && (
              <div className="search-filterbar__group">
                <span>年份</span>
                <button type="button" className={!year ? 'is-active' : ''} onClick={() => setYear('')}>全部</button>
                {years.map((item) => (
                  <button key={item} type="button" className={year === item ? 'is-active' : ''} onClick={() => setYear(item)}>
                    {item}
                  </button>
                ))}
              </div>
            )}
            {activeSource !== 'all' && (
              <Link className="search-filterbar__browse" to={`/browse/${encodeURIComponent(activeSource)}`}>
                按分类浏览 <ArrowRight size={13} />
              </Link>
            )}
          </div>
          )}

          {browseCategories.length > 0 && (
            <div className="search-categorybar">
              <span>按分类浏览 {results.find((item) => item.sourceId === browseSourceId)?.sourceName || ''}</span>
              <div>
                {browseCategories.map((category) => (
                  <Link key={category.type_id} to={`/browse/${encodeURIComponent(browseSourceId)}?category=${encodeURIComponent(category.type_id)}`}>
                    {category.type_name}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {shown.length === 0 && (
            <Empty
              title="当前筛选没有结果"
              description="清空类型或年份筛选，或者换一个片源。"
              action={{ label: '清空筛选', onClick: () => { setGenre(''); setYear(''); } }}
            />
          )}

          {shown.map((group) => (
            <section key={group.sourceId} className="search-group">
              <header>
                <div>
                  <h2>{group.sourceName}</h2>
                  <span>{group.total} 条结果 · {group.elapsedMs}ms</span>
                </div>
                <span className="source-chip source-chip--static">{group.sourceId}</span>
              </header>
              <div className="grid grid--posters">
                {group.list.map((vod, index) => (
                  <Poster key={`${vod.vod_id}-${index}`} vod={vod} />
                ))}
              </div>
            </section>
          ))}

          {failures.length > 0 && (
            <div className="search-failures">
              <button type="button" onClick={() => setShowErrors((value) => !value)}>
                <TriangleAlert size={15} /> {failures.length} 个片源没有返回结果 {showErrors ? '收起' : '查看原因'}
              </button>
              {showErrors && (
                <ul>
                  {failures.map((item) => (
                    <li key={item.sourceId}>
                      <strong>{item.sourceName}</strong>
                      <span>{item.error}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
