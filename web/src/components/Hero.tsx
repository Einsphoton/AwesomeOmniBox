import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Info, Play, Shuffle, Star } from 'lucide-react';
import type { VodItem } from '../../../shared/api';
import SmartImage from './SmartImage';
import { useApp } from '../context/AppContext';

export default function Hero({ items, stats }: { items: VodItem[]; stats?: { sources: number; titles: number } }) {
  const { settings } = useApp();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const slides = useMemo(() => items.slice(0, 6), [items]);
  const active = slides[index];

  useEffect(() => {
    if (slides.length <= 1 || paused) return;
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % slides.length), 8500);
    return () => window.clearInterval(timer);
  }, [slides.length, paused]);

  useEffect(() => {
    setIndex(0);
  }, [items]);

  const next = useCallback(() => setIndex((value) => (value + 1) % Math.max(1, slides.length)), [slides.length]);

  if (!active) return null;
  const backdrop = active.vod_backdrop || active.vod_pic;
  const hasBackdrop = Boolean(active.vod_backdrop);
  const detailUrl =
    `/title/${encodeURIComponent(active.source_id || '')}/${encodeURIComponent(active.vod_id)}` +
    (active.source_name ? `?sourceName=${encodeURIComponent(active.source_name)}` : '');

  return (
    <section
      className="hero"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-label="精选推荐"
    >
      <div className="hero__bg" key={`bg-${active.vod_id}`}>
        <SmartImage src={backdrop} alt={active.vod_name} eager className={hasBackdrop ? 'hero__image' : 'hero__image hero__image--blur'} />
      </div>
      <div className="hero__shade" />
      {!hasBackdrop && (
        <div className="hero__poster" key={`poster-${active.vod_id}`}>
          <SmartImage src={active.vod_pic} alt={active.vod_name} eager />
        </div>
      )}

      <div className="hero__content" key={`content-${active.vod_id}`}>
        <div className="hero__eyebrow">
          <span className="hero__spark" />
          {active.source_name || 'AURORA SELECTION'}
          <span className="hero__dot">·</span>
          {settings.siteName}
        </div>
        <h1>{active.vod_name}</h1>
        <div className="hero__meta">
          {active.vod_douban_score && active.vod_douban_score !== '—' && (
            <span className="hero__score">
              <Star size={14} fill="currentColor" /> {active.vod_douban_score}
            </span>
          )}
          {active.vod_year && <span>{active.vod_year}</span>}
          {active.type_name && <span>{active.type_name}</span>}
          {active.vod_remarks && <span className="hero__remark">{active.vod_remarks}</span>}
        </div>
        <p className="hero__desc">
          {active.vod_subtitle
            ? `${active.vod_subtitle}。从「${active.source_name || '片源'}」聚合而来，点开即可查看线路与剧集。`
            : `来自「${active.source_name || '片源'}」的推荐。Aurora 会把不同站点、不同线路整理到同一张详情页里。`}
        </p>
        <div className="hero__actions">
          <Link to={detailUrl} className="btn btn--primary">
            <Play size={18} fill="currentColor" /> 立即播放
          </Link>
          <Link to={detailUrl} className="btn btn--ghost">
            <Info size={17} /> 查看详情
          </Link>
          <button type="button" className="btn btn--icon" onClick={next} aria-label="换一部">
            <Shuffle size={17} />
          </button>
        </div>
      </div>

      {stats && (
        <div className="hero__stats" aria-hidden="true">
          <span>LIVE INDEX</span>
          <div>
            <strong>{String(stats.sources).padStart(2, '0')}</strong>
            <em>sources</em>
          </div>
          <div>
            <strong>{String(stats.titles).padStart(3, '0')}</strong>
            <em>titles</em>
          </div>
          <i className="hero__stats-line" />
          <small>SYNCED {new Date().getFullYear()}</small>
        </div>
      )}

      <div className="hero__side">
        <span className="hero__index">
          {String(index + 1).padStart(2, '0')} <i>/ {String(slides.length).padStart(2, '0')}</i>
        </span>
        <div className="hero__dots">
          {slides.map((item, slideIndex) => (
            <button
              key={item.vod_id}
              type="button"
              className={slideIndex === index ? 'is-active' : ''}
              onClick={() => setIndex(slideIndex)}
              aria-label={`切换到 ${item.vod_name}`}
            />
          ))}
        </div>
        <Link to="/search" className="hero__browse">
          浏览全部 <ChevronRight size={15} />
        </Link>
      </div>
    </section>
  );
}
