import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import type { SearchAggregate } from '../../../shared/api';
import { matchesFacets, regions, releaseYear } from '../../../shared/facets';
import { api } from '../lib/api';
import FacetSelect from '../components/FacetSelect';
import Poster from '../components/Poster';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';

const RECENT_KEY = 'aurora.recent-searches';
const options = (values: string[]) => [...new Set(values.filter(Boolean))].map((value) => ({ name: value, value }));

export default function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') || '').trim();
  const activeSource = params.get('source') || '';
  const genre = params.get('genre') || '';
  const year = params.get('year') || '';
  const area = params.get('area') || '';
  const [draft, setDraft] = useState(query);
  const [data, setData] = useState<SearchAggregate | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); }
    catch { return []; }
  });

  useEffect(() => setDraft(query), [query]);
  useEffect(() => {
    if (!query) return;
    let live = true;
    setData(null);
    setError('');
    api.search(query).then((result) => {
      if (!live) return;
      setData(result);
      setRecent((list) => {
        const next = [query, ...list.filter((value) => value !== query)].slice(0, 8);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* private mode */ }
        return next;
      });
    }).catch((failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [query, retry]);

  function update(patch: Record<string, string>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next);
  }

  const validData = data?.query === query ? data : null;
  const groups = validData?.results.filter((group) => group.list.length > 0) ?? [];
  const sourceGroups = groups.filter((group) => !activeSource || group.sourceId === activeSource);
  const items = sourceGroups.flatMap((group) => group.list);
  const shown = sourceGroups.map((group) => ({
    ...group,
    list: group.list.filter((vod) => (!genre || vod.type_name === genre) && matchesFacets(vod, year, area)),
  })).filter((group) => group.list.length);
  const failures = validData?.results.filter((group) => group.error) ?? [];
  const total = shown.reduce((sum, group) => sum + group.list.length, 0);

  return (
    <div className="collection search-page">
      <header className="collection__head">
        <div><h1>{query ? `搜索「${query}」` : '搜索影片'}</h1>{validData && <p aria-live="polite">{total} 条结果</p>}</div>
      </header>
      <form className="search-landing__form" onSubmit={(event) => {
        event.preventDefault();
        const value = draft.trim();
        if (value) setParams({ q: value });
      }}>
        <SearchIcon size={20} />
        <input aria-label="片名" autoFocus={!query} value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder="输入电影、剧集或动漫片名" />
        <button className="btn btn--primary" type="submit">搜索</button>
      </form>

      {!query && recent.length > 0 && (
        <div className="search-recent"><span>最近搜索</span>
          {recent.map((value) => <button type="button" key={value} onClick={() => setParams({ q: value })}>{value}</button>)}
        </div>
      )}
      {query && (error ? <Empty title="搜索失败" description={error} action={{ label: '重试', onClick: () => setRetry(retry + 1) }} />
        : !validData ? <Spinner label="正在搜索片源…" />
        : (
          <>
            {groups.length > 0 && (
              <div className="collection__filters">
                <FacetSelect label="片源" value={activeSource} options={groups.map((group) => ({ name: group.sourceName, value: group.sourceId }))}
                  onChange={(value) => update({ source: value, genre: '', year: '', area: '' })} />
                <FacetSelect label="类型" value={genre} options={options(items.map((vod) => vod.type_name || ''))} onChange={(value) => update({ genre: value })} />
                <FacetSelect label="年份" value={year} options={options(items.map((vod) => releaseYear(vod.vod_year)).sort().reverse())} onChange={(value) => update({ year: value })} />
                <FacetSelect label="地区" value={area} options={options(items.flatMap((vod) => regions(vod.vod_area)))} onChange={(value) => update({ area: value })} />
                {(genre || year || area) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => update({ genre: '', year: '', area: '' })}>清空筛选</button>}
              </div>
            )}
            {shown.length === 0 && <Empty title={groups.length ? '没有符合条件的影片' : '没有找到相关影片'} />}
            {shown.map((group) => (
              <section key={group.sourceId} className="search-group">
                <header>
                  <div><h2>{group.sourceName}</h2><span>{group.list.length} 条结果</span></div>
                  <Link to={`/browse/${encodeURIComponent(group.sourceId)}`} className="btn btn--ghost btn--sm">浏览片源</Link>
                </header>
                <div className="grid grid--posters">
                  {group.list.map((vod, index) => <Poster key={`${vod.vod_id}-${index}`} vod={vod} />)}
                </div>
              </section>
            ))}
            {failures.length > 0 && <details className="search-failures">
              <summary>{failures.length} 个片源返回错误</summary>
              <ul>{failures.map((item) => <li key={item.sourceId}><strong>{item.sourceName}</strong> {item.error}</li>)}</ul>
            </details>}
          </>
        ))}
    </div>
  );
}
