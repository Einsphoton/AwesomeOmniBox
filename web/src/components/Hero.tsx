import { validRating } from '../../../shared/rating';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import type { VodItem } from '../../../shared/api';
import SmartImage from './SmartImage';

export default function Hero({ items }: { items: VodItem[] }) {
  const [index, setIndex] = useState(0);
  const slides = items.slice(0, 6);
  useEffect(() => setIndex((current) => Math.min(current, Math.max(0, slides.length - 1))), [slides.length]);
  const active = slides[index] || slides[0];
  if (!active) return null;
  const detailUrl = `/title/${encodeURIComponent(active.source_id || '')}/${encodeURIComponent(active.vod_id)}`;
  const advance = (step: number) => setIndex((index + step + slides.length) % slides.length);

  return (
    <section className="showcase" aria-label="精选影片">
      <div className={active.vod_backdrop ? 'showcase__art' : 'showcase__art showcase__art--poster'}>
        <SmartImage key={active.vod_id} src={active.vod_backdrop || active.vod_pic} alt="" eager fallbackSeed={active.vod_name} />
      </div>
      <div className="showcase__content">
        {active.source_name && <span className="showcase__source">{active.source_name}</span>}
        <h1>{active.vod_name}</h1>
        {active.vod_subtitle && <p>{active.vod_subtitle}</p>}
        <div className="showcase__meta">
          {[active.vod_year, active.type_name, active.vod_remarks].filter(Boolean).map((item, itemIndex) => (
            <span key={itemIndex}>{item}</span>
          ))}
          {validRating(active.vod_douban_score) && <span><Star size={14} /> {active.vod_douban_score}</span>}
        </div>
        <Link to={detailUrl} className="btn btn--primary">查看详情 <ArrowUpRight size={18} /></Link>
      </div>
      {slides.length > 1 && (
        <div className="showcase__switch">
          <button type="button" onClick={() => advance(-1)} aria-label="上一部"><ChevronLeft size={19} /></button>
          <div className="showcase__steps">
            {slides.map((item, i) => <button key={`${item.vod_id}-${i}`} type="button" className={i === index ? 'is-active' : ''} aria-current={i === index}
              onClick={() => setIndex(i)} aria-label={`切换到 ${item.vod_name}`} />)}
          </div>
          <button type="button" onClick={() => advance(1)} aria-label="下一部"><ChevronRight size={19} /></button>
        </div>
      )}
    </section>
  );
}
