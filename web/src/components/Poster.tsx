import { validRating } from '../../../shared/rating';
import { Link } from 'react-router-dom';
import { Play } from 'lucide-react';
import type { VodItem } from '../../../shared/api';
import SmartImage from './SmartImage';
import { scoreTone } from '../lib/format';

interface PosterProps {
  vod: VodItem;
  rank?: number;
  showSource?: boolean;
  size?: 'normal' | 'large';
}

export default function Poster({ vod, rank, showSource, size = 'normal' }: PosterProps) {
  const to =
    `/title/${encodeURIComponent(vod.source_id || '')}/${encodeURIComponent(vod.vod_id)}` +
    (vod.source_name ? `?sourceName=${encodeURIComponent(vod.source_name)}` : '');
  return (
    <Link to={to} className={`poster poster--${size}`} aria-label={`${vod.vod_name} 详情`}>
      <div className="poster__art">
        <SmartImage src={vod.vod_pic} alt={vod.vod_name} fallbackSeed={vod.vod_name} />
        <div className="poster__veil" />
        {typeof rank === 'number' && <span className="poster__rank">{String(rank).padStart(2, '0')}</span>}
        {validRating(vod.vod_douban_score) && (
          <span className={`poster__score poster__score--${scoreTone(vod.vod_douban_score)}`}>
            {vod.vod_douban_score}
          </span>
        )}
        <span className="poster__play">
          <Play size={18} fill="currentColor" />
        </span>
        {vod.vod_remarks && <span className="poster__remark">{vod.vod_remarks}</span>}
      </div>
      <div className="poster__meta">
        <strong title={vod.vod_name}>{vod.vod_name}</strong>
        <span>
          {[vod.vod_year, vod.type_name].filter(Boolean).join(' · ') || vod.vod_subtitle || ' '}
        </span>
        {showSource && vod.source_name && <em>{vod.source_name}</em>}
      </div>
    </Link>
  );
}
