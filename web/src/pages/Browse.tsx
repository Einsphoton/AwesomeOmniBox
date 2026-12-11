import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Filter, LayoutGrid, RotateCw } from 'lucide-react';
import type { Category, CategoryPayload, FilterDef, HomePayload } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import Poster from '../components/Poster';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';

function readFilters(value: string | null): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

export default function BrowsePage() {
  const rawSourceId = useParams().sourceId || '';
  const sourceId = (() => { try { return decodeURIComponent(rawSourceId); } catch { return rawSourceId; } })();
  const [params, setParams] = useSearchParams();
  const { sources, notify } = useApp();
  const source = sources.find((item) => item.id === sourceId);
  const [home, setHome] = useState<HomePayload | null>(null);
  const [categoryId, setCategoryId] = useState(params.get('category') || '');
  const [filters, setFilters] = useState<Record<string, string>>(() => readFilters(params.get('filters')));
  const [page, setPage] = useState(1);
  const [payload, setPayload] = useState<CategoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setHome(null);
    setCategoryId('');
    setFilters(readFilters(params.get('filters')));
    setPayload(null);
    setPage(1);
    setError('');
    setLoading(true);
    if (!sourceId) {
      setError('片源地址为空，请从侧栏重新选择。');
      setLoading(false);
      return () => { alive = false; };
    }
    if (sources.length > 0 && !source) {
      setError('这个片源不存在或已被移除，请从左侧重新选择。');
      setLoading(false);
      return () => { alive = false; };
    }
    (async () => {
      try {
        const result = await api.home(sourceId, true);
        if (!alive) return;
        const section = result.sections[0];
        if (section?.error) throw new Error(section.error);
        const data = section?.data || { class: [], list: [] };
        setHome(data);
        const requested = params.get('category') || '';
        const preferred = data.class.find((item) => item.type_id === requested);
        setCategoryId(
          preferred?.type_id
            || (data.class.some((item) => item.type_id === 'all') ? 'all' : data.class[0]?.type_id || ''),
        );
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
  }, [sourceId, source?.id, sources.length]);

  useEffect(() => {
    if (!categoryId) return;
    let alive = true;
    setLoading(true);
    (async () => {
      try {
        const result = await api.category(sourceId, categoryId, page, filters);
        if (!alive) return;
        setPayload(result);
        setError('');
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
  }, [sourceId, categoryId, page, filters]);

  const activeCategory: Category | undefined = home?.class.find((item) => item.type_id === categoryId);
  const filterDefs: FilterDef[] = (home?.filters?.[categoryId] as FilterDef[]) || [];

  const selectCategory = (id: string) => {
    setCategoryId(id);
    setPage(1);
    setFilters({});
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('category', id);
      next.delete('filters');
      return next;
    });
  };

  const setFilter = (key: string, value: string) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      setParams((current) => {
        const query = new URLSearchParams(current);
        query.set('category', categoryId);
        query.set('filters', JSON.stringify(next));
        return query;
      });
      return next;
    });
    setPage(1);
  };

  const title = source?.name || '片源';
  const totalText = useMemo(() => {
    if (!payload) return '';
    if (payload.total) return `${payload.total} 部`;
    return `${payload.list.length} 部`;
  }, [payload]);

  return (
    <div className="browse-page">
      <header className="browse-hero">
        <div className="browse-hero__glow" />
        <div className="browse-hero__content">
          <Link to="/" className="back-link"><ArrowLeft size={15} /> 返回首页</Link>
          <span className="eyebrow">{source?.group || 'SOURCE'} / BROWSE</span>
          <h1>{title}</h1>
          <p>{source?.description || '来自该片源的分类浏览。Aurora 会把分类与筛选条件原样传递给爬虫脚本。'}</p>
          <div className="browse-hero__meta">
            <span><LayoutGrid size={14} /> {totalText || '—'}</span>
            <span>v{source?.version || '1.0.0'}</span>
            <span className={source?.status?.ok === false ? 'is-bad' : 'is-good'}>
              {source?.status?.ok === false ? '最近一次探测失败' : '片源已启用'}
            </span>
          </div>
        </div>
      </header>

      <div className="browse-toolbar">
        <div className="category-tabs">
          {(home?.class || []).map((item) => (
            <button
              key={item.type_id}
              type="button"
              className={item.type_id === categoryId ? 'is-active' : ''}
              onClick={() => selectCategory(item.type_id)}
            >
              {item.type_name}
            </button>
          ))}
        </div>
        <button type="button" className="icon-btn" onClick={() => setPage(1)} aria-label="刷新">
          <RotateCw size={16} />
        </button>
      </div>

      {filterDefs.length > 0 && (
        <div className="filters">
          {filterDefs.map((def) => (
            <div key={def.key} className="filters__row">
              <span><Filter size={13} /> {def.name}</span>
              <div className="filters__options">
                <button
                  type="button"
                  className={!filters[def.key] ? 'is-active' : ''}
                  onClick={() => setFilter(def.key, '')}
                >
                  全部
                </button>
                {(def.value || []).map((option) => (
                  <button
                    key={`${def.key}-${option.value}`}
                    type="button"
                    className={filters[def.key] === option.value ? 'is-active' : ''}
                    onClick={() => setFilter(def.key, option.value)}
                  >
                    {option.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {loading && !payload ? (
        <Spinner label="正在读取分类…" />
      ) : error ? (
        <Empty
          title="这个片源暂时没有返回内容"
          description={error}
          action={{ label: '重试', onClick: () => setPage((value) => value) }}
        />
      ) : payload && payload.list.length > 0 ? (
        <>
          <div className="grid grid--posters">
            {payload.list.map((vod, index) => (
              <Poster key={`${vod.vod_id}-${index}`} vod={{ ...vod, source_id: sourceId, source_name: title }} />
            ))}
          </div>
          <div className="pager">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={page <= 1}
              onClick={() => {
                setPage((value) => Math.max(1, value - 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <ChevronLeft size={15} /> 上一页
            </button>
            <span>
              第 {payload.page} 页 {payload.pagecount ? `/ ${payload.pagecount}` : ''}
            </span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={Boolean(payload.pagecount && page >= payload.pagecount)}
              onClick={() => {
                setPage((value) => value + 1);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              下一页 <ChevronRight size={15} />
            </button>
          </div>
        </>
      ) : (
        <Empty
          title={activeCategory ? `「${activeCategory.type_name}」还没有内容` : '没有分类数据'}
          description="这个片源可能没有实现 category()，或者筛选条件太窄。回到首页看看推荐，或换一个分类。"
          action={{ label: '返回首页', to: '/' }}
        />
      )}
    </div>
  );
}
