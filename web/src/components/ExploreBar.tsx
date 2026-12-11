import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, SlidersHorizontal } from 'lucide-react';
import type { FilterDef, HomeSection } from '../../../shared/api';

export default function ExploreBar({ sections }: { sections: HomeSection[] }) {
  const usable = useMemo(() => sections.filter((section) => !section.error && (section.data.class?.length || 0) > 0), [sections]);
  const [sourceId, setSourceId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [filterValues, setFilterValues] = useState<Record<string, string>>({});

  const section = usable.find((item) => item.source.id === sourceId) || usable[0];
  const categories = section?.data.class || [];
  const activeCategory = categories.find((item) => item.type_id === categoryId) || categories[0];
  const filterDefs: FilterDef[] = (section?.data.filters?.[activeCategory?.type_id || ''] as FilterDef[]) || [];
  const primary = filterDefs[0];

  useEffect(() => {
    if (!usable.length) return;
    if (!usable.some((item) => item.source.id === sourceId)) {
      setSourceId(usable[0].source.id);
      setCategoryId('');
      setFilterValues({});
    }
  }, [usable, sourceId]);

  useEffect(() => {
    if (!categories.length) return;
    if (!categories.some((item) => item.type_id === categoryId)) {
      setCategoryId(categories[0].type_id);
      setFilterValues({});
    }
  }, [categories, categoryId]);

  if (!section || !activeCategory) return null;

  const href = (() => {
    const params = new URLSearchParams({ category: activeCategory.type_id });
    if (Object.keys(filterValues).length > 0) params.set('filters', JSON.stringify(filterValues));
    return `/browse/${encodeURIComponent(section.source.id)}?${params.toString()}`;
  })();

  return (
    <section className="home-explore">
      <div className="home-explore__head">
        <div>
          <span className="eyebrow"><SlidersHorizontal size={13} /> QUICK BROWSE</span>
          <h2>按片源与分类探索</h2>
          <p>选一个片源和分类，直接进入筛选浏览。完整筛选条件（地区、年份、排序）在片源页。</p>
        </div>
        <Link to={href} className="home-explore__go">查看筛选结果 <ArrowRight size={14} /></Link>
      </div>

      <div className="home-explore__line">
        <span className="home-explore__label">片源</span>
        <div className="home-explore__chips">
          {usable.map((item) => (
            <button
              key={item.source.id}
              type="button"
              className={item.source.id === section.source.id ? 'is-active' : ''}
              onClick={() => {
                setSourceId(item.source.id);
                setCategoryId('');
                setFilterValues({});
              }}
            >
              {item.source.name}
            </button>
          ))}
        </div>
      </div>

      <div className="home-explore__line">
        <span className="home-explore__label">分类</span>
        <div className="home-explore__chips">
          {categories.map((item) => (
            <button
              key={item.type_id}
              type="button"
              className={item.type_id === activeCategory.type_id ? 'is-active' : ''}
              onClick={() => {
                setCategoryId(item.type_id);
                setFilterValues({});
              }}
            >
              {item.type_name}
            </button>
          ))}
        </div>
      </div>

      {primary && (
        <div className="home-explore__line">
          <span className="home-explore__label">{primary.name}</span>
          <div className="home-explore__chips">
            <button
              type="button"
              className={!filterValues[primary.key] ? 'is-active' : ''}
              onClick={() => setFilterValues((prev) => {
                const next = { ...prev };
                delete next[primary.key];
                return next;
              })}
            >
              全部
            </button>
            {primary.value.filter((item) => item.value !== 'all').slice(0, 12).map((item) => (
              <button
                key={item.value}
                type="button"
                className={filterValues[primary.key] === item.value ? 'is-active' : ''}
                onClick={() => setFilterValues((prev) => ({ ...prev, [primary.key]: item.value }))}
              >
                {item.name}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
