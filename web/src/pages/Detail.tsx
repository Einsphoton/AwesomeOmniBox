import { validRating } from '../../../shared/rating';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Bookmark, BookmarkCheck, Calendar, Clapperboard, Clock3, Copy, Play, Star, Tv,
} from 'lucide-react';
import type { DetailVod, HistoryItem } from '../../../shared/api';
import { api } from '../lib/api';
import { useApp } from '../context/AppContext';
import SmartImage from '../components/SmartImage';
import Empty from '../components/Empty';
import Spinner from '../components/Spinner';
import { formatDuration, progressPercent, scoreTone } from '../lib/format';

export default function DetailPage() {
  const { sourceId = '', vodId = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { sources, notify } = useApp();
  const source = sources.find((item) => item.id === sourceId);
  const [detail, setDetail] = useState<DetailVod | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lineIndex, setLineIndex] = useState(0);
  const [favorited, setFavorited] = useState(false);
  const [history, setHistory] = useState<HistoryItem | null>(null);
  const [descExpanded, setDescExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLineIndex(0);
    (async () => {
      try {
        const [nextDetail, favorites, historyData] = await Promise.all([
          api.detail(sourceId, vodId),
          api.favorites().catch(() => ({ items: [] })),
          api.history().catch(() => ({ items: [] })),
        ]);
        if (!alive) return;
        setDetail(nextDetail);
        if (!validRating(nextDetail.vod_douban_score)) {
          void api.rating(sourceId, vodId).then(({ rating }) => {
            if (alive && rating) {
              setDetail({ ...nextDetail, vod_douban_score: rating.score, vod_douban_id: rating.doubanId });
            }
          }).catch(() => {});
        }
        setFavorited(favorites.items.some((item) => item.key === `${sourceId}:${vodId}`));
        setHistory(historyData.items.find((item) => item.key === `${sourceId}:${vodId}`) || null);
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
  }, [sourceId, vodId]);

  const line = detail?.vod_play_sources?.[lineIndex];
  const episodes = line?.episodes || [];
  const sourceName = source?.name || detail?.source_name || params.get('sourceName') || sourceId;

  const watchUrl = (episodeIndex: number) => {
    const episode = episodes[episodeIndex];
    if (!episode || !detail) return '';
    const search = new URLSearchParams({
      source: sourceId,
      id: vodId,
      playId: episode.playId,
      name: detail.vod_name,
      ep: episode.name,
      si: String(lineIndex),
      ei: String(episodeIndex),
    });
    return `/watch?${search.toString()}`;
  };

  const playTarget = useMemo(() => {
    if (!detail || !line || episodes.length === 0) return '';
    if (history) {
      const sameLine = history.sourceIndex === lineIndex;
      const episodeIndex = sameLine ? history.episodeIndex : 0;
      if (episodes[episodeIndex]) return watchUrl(episodeIndex);
    }
    return watchUrl(0);
  }, [detail, line, episodes, history, lineIndex]);

  const toggleFavorite = async () => {
    if (!detail) return;
    try {
      const result = await api.toggleFavorite(sourceId, detail, sourceName);
      setFavorited(result.favorited);
      notify(result.favorited ? '已加入片单' : '已从片单移除', 'success');
    } catch (caught) {
      notify((caught as Error).message, 'error');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify('链接已复制', 'success');
    } catch {
      notify('浏览器拒绝了复制权限', 'error');
    }
  };

  if (loading) return <div className="detail-loading"><Spinner label="正在读取详情…" /></div>;
  if (error || !detail) {
    return (
      <Empty
        title="详情暂时不可用"
        description={error || '片源没有返回这条内容'}
        action={{ label: '返回', onClick: () => navigate(-1) }}
      />
    );
  }

  const backdrop = detail.vod_backdrop || detail.vod_pic;
  const score = validRating(detail.vod_douban_score);

  return (
    <article className="detail">
      <div className="detail__backdrop">
        <SmartImage src={backdrop} alt={detail.vod_name} eager className="detail__backdrop-img" />
        <div className="detail__backdrop-shade" />
      </div>

      <div className="detail__topbar">
        <button type="button" className="back-link" onClick={() => navigate(-1)}>
          <ArrowLeft size={16} /> 返回
        </button>
        <div className="detail__top-actions">
          <button type="button" className="icon-btn" onClick={copyLink} aria-label="复制链接">
            <Copy size={16} />
          </button>
          <button type="button" className={favorited ? 'icon-btn is-active' : 'icon-btn'} onClick={toggleFavorite} aria-label="收藏">
            {favorited ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>
        </div>
      </div>

      <header className="detail__hero">
        <div className="detail__poster">
          <SmartImage src={detail.vod_pic} alt={detail.vod_name} eager fallbackSeed={detail.vod_name} />
        </div>
        <div className="detail__info">
          <div className="detail__source">
            <span className="source-chip source-chip--static">{sourceName}</span>
            {detail.vod_remarks && <span className="detail__remarks">{detail.vod_remarks}</span>}
          </div>
          <h1>{detail.vod_name}</h1>
          {detail.vod_subtitle && <p className="detail__subtitle">{detail.vod_subtitle}</p>}
          <div className="detail__meta">
            {score && (
              <span className={`detail__score detail__score--${scoreTone(score)}`}>
                <Star size={14} fill="currentColor" /> {detail.vod_douban_id ? "豆瓣 " : ""}{score}
              </span>
            )}
            {detail.vod_year && <span><Calendar size={14} /> {detail.vod_year}</span>}
            {detail.type_name && <span><Clapperboard size={14} /> {detail.type_name}</span>}
            {detail.vod_area && <span>{detail.vod_area}</span>}
            {detail.vod_director && <span>导演 {detail.vod_director}</span>}
          </div>
          <p className={descExpanded ? 'detail__desc is-open' : 'detail__desc'}>
            {detail.vod_content || '这个片源没有提供简介。'}
          </p>
          <button type="button" className="detail__more" onClick={() => setDescExpanded((value) => !value)}>
            {descExpanded ? '收起简介' : '展开简介'}
          </button>

          <dl className="detail__credits">
            {detail.vod_director && <div><dt>导演</dt><dd>{detail.vod_director}</dd></div>}
            {detail.vod_actor && <div><dt>主演</dt><dd>{detail.vod_actor}</dd></div>}
            {detail.vod_area && <div><dt>地区</dt><dd>{detail.vod_area}</dd></div>}
            <div><dt>来源</dt><dd>{sourceName}</dd></div>
          </dl>

          <div className="detail__actions">
            {playTarget ? (
              <Link to={playTarget} className="btn btn--primary btn--lg">
                <Play size={20} fill="currentColor" />
                {history ? '继续观看' : '立即播放'}
              </Link>
            ) : (
              <button type="button" className="btn btn--primary btn--lg" disabled>
                <Play size={20} /> 暂无播放地址
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--lg" onClick={toggleFavorite}>
              {favorited ? <BookmarkCheck size={18} /> : <Bookmark size={18} />}
              {favorited ? '已在片单' : '加入片单'}
            </button>
          </div>

          {history && (
            <div className="detail__resume">
              <Clock3 size={14} />
              上次看到 {history.episodeName} · {formatDuration(history.position)}
              <span className="detail__resume-bar">
                <i style={{ width: `${progressPercent(history.position, history.duration)}%` }} />
              </span>
            </div>
          )}
        </div>
      </header>

      <section className="detail__play">
        <div className="detail__play-head">
          <div>
            <span className="eyebrow">PLAY SOURCES</span>
            <h2>播放线路</h2>
          </div>
          <span className="detail__play-meta">
            <Tv size={14} /> {detail.vod_play_sources?.length || 0} 条线路 · 来自 {sourceName}
          </span>
        </div>

        {detail.vod_play_sources && detail.vod_play_sources.length > 0 ? (
          <>
            <div className="line-tabs">
              {detail.vod_play_sources.map((item, index) => (
                <button
                  key={`${item.name}-${index}`}
                  type="button"
                  className={index === lineIndex ? 'is-active' : ''}
                  onClick={() => setLineIndex(index)}
                >
                  {item.name}
                  <span>{item.episodes.length}</span>
                </button>
              ))}
            </div>
            <div className="episode-grid">
              {episodes.map((episode, index) => {
                const active = history?.sourceIndex === lineIndex && history?.episodeIndex === index;
                return (
                  <Link
                    key={`${episode.playId}-${index}`}
                    to={watchUrl(index)}
                    className={active ? 'episode is-active' : 'episode'}
                    title={episode.name}
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <strong>{episode.name}</strong>
                    {active && <i>看到这里</i>}
                  </Link>
                );
              })}
            </div>
          </>
        ) : (
          <Empty
            title="这个条目没有播放线路"
            description="可能是推送型片源，或者详情脚本没有返回 vod_play_sources。可以到设置里测试该源。"
            action={{ label: '管理片源', to: '/settings' }}
          />
        )}
      </section>

      <footer className="detail__foot">
        <span>Aurora 不存储任何视频文件，仅聚合片源返回的公开链接。</span>
        <Link to={`/browse/${encodeURIComponent(sourceId)}`}>浏览「{sourceName}」全部内容 →</Link>
      </footer>
    </article>
  );
}
