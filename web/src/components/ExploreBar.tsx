import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { HomeSection } from '../../../shared/api';
import FacetSelect from './FacetSelect';

export default function ExploreBar({ sections }: { sections: HomeSection[] }) {
  const available = sections.filter((section) => !section.error && section.data.class.length);
  const [source, setSource] = useState('');
  const [category, setCategory] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const section = available.find((item) => item.source.id === source) ?? available[0];
  if (!section) return null;

  const categories = section.data.class;
  const active = categories.find((item) => item.type_id === category) ?? categories[0];
  const definitions = section.data.filters?.[active.type_id] ?? [];
  const filters = [
    definitions.find((item) => /year|年份|年代/i.test(item.key + item.name)),
    definitions.find((item) => /area|region|country|地区|国家/i.test(item.key + item.name)),
  ];
  const params = new URLSearchParams({ category: active.type_id });
  if (Object.values(values).some(Boolean)) params.set('filters', JSON.stringify(values));

  return (
    <section className="discovery" aria-labelledby="discovery-title">
      <h2 id="discovery-title">找片</h2>
      <div className="discovery__fields">
        <label className="facet-select">
          <span>片源</span>
          <select value={section.source.id} onChange={(event) => { setSource(event.target.value); setCategory(''); setValues({}); }}>
            {available.map((item) => <option key={item.source.id} value={item.source.id}>{item.source.name}</option>)}
          </select>
        </label>
        <label className="facet-select">
          <span>分类</span>
          <select value={active.type_id} onChange={(event) => { setCategory(event.target.value); setValues({}); }}>
            {categories.map((item) => <option key={item.type_id} value={item.type_id}>{item.type_name}</option>)}
          </select>
        </label>
        {filters.map((definition, index) => (
          <FacetSelect key={definition?.key ?? index} label={index === 0 ? '年份' : '地区'}
            options={definition?.value ?? []} value={definition ? values[definition.key] || '' : ''}
            onChange={(value) => { if (definition) setValues({ ...values, [definition.key]: value }); }} />
        ))}
      </div>
      <Link className="btn btn--primary" to={`/browse/${encodeURIComponent(section.source.id)}?${params}`}>查看影片 <ArrowUpRight size={17} /></Link>
    </section>
  );
}
