import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { CategoryPayload, HomePayload } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import FacetSelect from '../components/FacetSelect';
import Poster from '../components/Poster';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';

function readFilters(value: string | null): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    return {};
  }
}

export default function BrowsePage() {
  const { sourceId = '' } = useParams();
  return <SourceBrowse key={sourceId} sourceId={sourceId} />;
}

function SourceBrowse({ sourceId }: { sourceId: string }) {
  const { sources } = useApp();
  const [params, setParams] = useSearchParams();
  const [home, setHome] = useState<HomePayload | null>(null);
  const [payload, setPayload] = useState<CategoryPayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const source = sources.find((item) => item.id === sourceId);
  const requested = params.get('category');
  const category = home?.class.find((item) => item.type_id === requested)
    ?? home?.class.find((item) => item.type_id === 'all') ?? home?.class[0];
  const categoryId = category?.type_id || '';
  const raw = params.get('filters');
  const filters = useMemo(() => readFilters(raw), [raw]);
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);

  useEffect(() => {
    let live = true;
    setError('');
    api.home(sourceId).then((result) => {
      if (!live) return;
      const section = result.sections[0];
      if (section?.error) throw new Error(section.error);
      setHome(section?.data ?? { class: [], list: [] });
    }).catch((failure: Error) => { if (live) setError(failure.message); });
    return () => { live = false; };
  }, [sourceId, reload]);

  useEffect(() => {
    if (!categoryId) return;
    let live = true;
    setLoading(true);
    setError('');
    api.category(sourceId, categoryId, page, filters).then((result) => {
      if (live) setPayload(result);
    }).catch((failure: Error) => {
      if (live) setError(failure.message);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [sourceId, categoryId, page, filters, reload]);

  function update(nextCategory: string, nextFilters: Record<string, string>, nextPage = 1) {
    const next = new URLSearchParams({ category: nextCategory });
    const selected = Object.fromEntries(Object.entries(nextFilters).filter(([, value]) => value));
    if (Object.keys(selected).length) next.set('filters', JSON.stringify(selected));
    if (nextPage > 1) next.set('page', String(nextPage));
    setParams(next);
  }

  const currentPageFilter = Boolean(filters._area || filters._year);
  const title = source?.name || '片源浏览';
  return (
    <div className="browse-page collection">
      <header className="collection__head">
        <div><h1>浏览影片</h1><p>{title}{category && ` · ${category.type_name}`}</p></div>
        <div className="collection__sources" aria-label="切换片源">
          {sources.filter((item) => item.enabled && !item.push).map((item) => (
            <Link key={item.id} to={`/browse/${encodeURIComponent(item.id)}`}
              aria-current={item.id === sourceId ? 'page' : undefined}>{item.name}</Link>
          ))}
        </div>
      </header>

      {home && (
        <>
          <div className="category-tabs" aria-label="分类">
            {home.class.map((item) => <button key={item.type_id} type="button"
              className={item.type_id === categoryId ? 'is-active' : ''} aria-pressed={item.type_id === categoryId}
              onClick={() => update(item.type_id, {})}>{item.type_name}</button>)}
          </div>
          <div className="collection__filters">
            {(home.filters?.[categoryId] ?? []).map((definition) => <FacetSelect key={definition.key} label={definition.name}
              options={definition.value ?? []} value={filters[definition.key] || ''}
              onChange={(value) => update(categoryId, { ...filters, [definition.key]: value })} />)}
            {Object.values(filters).some(Boolean) && <button type="button" className="btn btn--ghost btn--sm" onClick={() => update(categoryId, {})}>清空筛选</button>}
          </div>
        </>
      )}

      {currentPageFilter && <p className="collection__note">该片源的年份或地区筛选仅适用于当前页。</p>}
      {error ? (
        <Empty title="暂时无法读取片源" description={error} action={{ label: '重试', onClick: () => setReload(reload + 1) }} />
      ) : !home || (categoryId && loading) ? (
        <Spinner label="正在读取分类…" />
      ) : payload?.list.length ? (
        <div className="grid grid--posters">
          {payload.list.map((vod, index) => <Poster key={`${vod.vod_id}-${index}`} vod={{ ...vod, source_id: sourceId, source_name: title }} />)}
        </div>
      ) : (
        <Empty title={category ? '这一页没有符合条件的影片' : '片源暂无分类'} />
      )}

      {!loading && !error && payload && (page > 1 || payload.pagecount > 1 || payload.list.length > 0) && (
        <div className="pager">
          <button type="button" className="btn btn--ghost btn--sm" disabled={page <= 1}
            onClick={() => update(categoryId, filters, page - 1)}><ChevronLeft size={16} />上一页</button>
          <span>第 {page} 页{payload.pagecount ? ` / ${payload.pagecount}` : ''}</span>
          <button type="button" className="btn btn--ghost btn--sm"
            disabled={payload.pagecount > 0 ? page >= payload.pagecount : !payload.list.length && !currentPageFilter}
            onClick={() => update(categoryId, filters, page + 1)}>下一页<ChevronRight size={16} /></button>
        </div>
      )}
    </div>
  );
}
