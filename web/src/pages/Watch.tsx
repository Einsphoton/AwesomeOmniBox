import { googleCast, prepareGoogleCast, type AirPlayVideo } from '../lib/cast';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Cast, ChevronRight, Link2, ListVideo, Radio, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { DetailVod, HistoryItem, PlayPayload, PlayResponse } from '../../../shared/api';
import { api, imageUrl, proxyMediaUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import Player from '../components/Player';
import Spinner from '../components/Spinner';
import Empty from '../components/Empty';
import Modal from '../components/Modal';
import type { CastTarget } from '../../../shared/api';

export default function WatchPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { settings, notify } = useApp();
  const source = params.get('source') || '';
  const id = params.get('id') || '';
  const playId = params.get('playId') || '';
  const initialName = params.get('name') || '';
  const initialEp = params.get('ep') || '';
  const sourceIndex = Number(params.get('si') || 0);
  const episodeIndex = Number(params.get('ei') || 0);

  const [detail, setDetail] = useState<DetailVod | null>(null);
  const [play, setPlay] = useState<PlayResponse | null>(null);
  const [history, setHistory] = useState<HistoryItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [urlIndex, setUrlIndex] = useState(0);
  const [useProxy, setUseProxy] = useState(settings.playback.preferProxy);
  const [resumeTime, setResumeTime] = useState(0);
  const [resumeApplied, setResumeApplied] = useState(false);
  const [showEpisodes, setShowEpisodes] = useState(true);
  const [castOpen, setCastOpen] = useState(false);
  const [castTargets, setCastTargets] = useState<CastTarget[]>([]);
  const [castLoading, setCastLoading] = useState(false);
  const [casting, setCasting] = useState('');
  const [googleAvailable, setGoogleAvailable] = useState(false);
  const [castError, setCastError] = useState('');
  const castVideo = useRef<AirPlayVideo | null>(null);
  const positionRef = useRef(0);

  const detailRef = useRef<DetailVod | null>(null);
  const playRef = useRef<PlayResponse | null>(null);
  detailRef.current = detail;
  playRef.current = play;

  const buildEpisodeUrl = (line: number, ep: number) => {
    const target = detailRef.current?.vod_play_sources?.[line]?.episodes?.[ep];
    if (!target || !detailRef.current) return '';
    const search = new URLSearchParams({
      source,
      id,
      playId: target.playId,
      name: detailRef.current.vod_name,
      ep: target.name,
      si: String(line),
      ei: String(ep),
    });
    return `/watch?${search.toString()}`;
  };

  /* First load: allow /watch?source=..&id=.. without playId. */
  useEffect(() => {
    if (playId) return;
    let alive = true;
    (async () => {
      try {
        const next = await api.detail(source, id);
        if (!alive) return;
        const first = next.vod_play_sources?.[0]?.episodes?.[0];
        if (!first) {
          setError('这个条目没有播放地址');
          setLoading(false);
          return;
        }
        const lineIndex = 0;
        navigate(
          `/watch?${new URLSearchParams({
            source,
            id,
            playId: first.playId,
            name: next.vod_name,
            ep: first.name,
            si: String(lineIndex),
            ei: '0',
          }).toString()}`,
          { replace: true },
        );
      } catch (caught) {
        if (!alive) return;
        setError((caught as Error).message);
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [playId, source, id, navigate]);

  useEffect(() => {
    if (!playId) return;
    let alive = true;
    setLoading(true);
    setError('');
    setResumeApplied(false);
    setUrlIndex(0);
    (async () => {
      try {
        const [nextPlay, nextDetail, historyData] = await Promise.all([
          api.play(source, playId),
          api.detail(source, id).catch(() => null),
          api.history().catch(() => ({ items: [] })),
        ]);
        if (!alive) return;
        setPlay(nextPlay);
        setDetail(nextDetail);
        const hit = historyData.items.find((item) => item.key === `${source}:${id}`);
        setHistory(hit || null);
        if (hit && hit.sourceIndex === sourceIndex && hit.episodeIndex === episodeIndex && hit.duration > 0) {
          setResumeTime(Math.min(hit.position, hit.duration - 10));
        } else {
          setResumeTime(0);
        }
        setResumeApplied(true);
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
  }, [source, id, playId, sourceIndex, episodeIndex]);

  const payload: PlayPayload | null = play?.play || null;
  const urls = payload?.urls || [];
  const activeUrl = urls[urlIndex]?.url || payload?.url || '';
  const isHls = useMemo(() => {
    return /m3u8/i.test(activeUrl) || payload?.flag === 'hls';
  }, [activeUrl, payload?.flag]);

  const headers = (payload?.header || payload?.headers || {}) as Record<string, string>;
  const isDirectMedia = /\.(m3u8|mp4|flv|mkv|webm)(?:$|[?#])/i.test(activeUrl) || /m3u8/i.test(activeUrl);
  const parsePage = payload?.parse === 1 && !isDirectMedia;
  const playableUrl = parsePage ? '' : activeUrl;
  const streamSrc = playableUrl
    ? useProxy || Object.keys(headers).length > 0
      ? proxyMediaUrl(playableUrl, headers)
      : playableUrl
    : '';

  const line = detail?.vod_play_sources?.[sourceIndex];
  const episodes = line?.episodes || [];
  const hasNext = episodeIndex + 1 < episodes.length;
  const sourceName = detail?.source_name || '';

  const latest = useRef({ detail, play, playId, sourceIndex, episodeIndex, source, id, sourceName });
  latest.current = { detail, play, playId, sourceIndex, episodeIndex, source, id, sourceName };
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const saveProgress = useRef(async (position: number, duration: number) => {
    const now = latest.current;
    if (!settingsRef.current.playback.rememberProgress || !now.detail || !now.playId) return;
    try {
      await api.saveHistory({
        sourceId: now.source,
        sourceName: now.sourceName || now.detail.source_name || '',
        vod: now.detail,
        episodeName: now.detail.vod_play_sources?.[now.sourceIndex]?.episodes?.[now.episodeIndex]?.name || initialEp,
        playId: now.playId,
        sourceIndex: now.sourceIndex,
        episodeIndex: now.episodeIndex,
        position,
        duration,
      });
    } catch {
      // Progress saving must never interrupt playback.
    }
  }).current;

  const openCast = async () => {
    setCastOpen(true);
    setCastError('');
    void prepareGoogleCast().then(setGoogleAvailable);
    setCastLoading(true);
    try {
      setCastTargets(await api.castTargets());
    } catch (caught) {
      setCastError((caught as Error).message);
      setCastTargets([]);
    } finally {
      setCastLoading(false);
    }
  };

  function networkStream() {
    const proxied = useProxy || Object.keys(headers).length > 0;
    const hubReachable = !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
    return proxied && hubReachable ? new URL(proxyMediaUrl(playableUrl, headers), window.location.href).href : playableUrl;
  }

  const castWithGoogle = async () => {
    setCasting('google');
    setCastError('');
    try {
      await googleCast(networkStream(), detail?.vod_name || initialName, initialEp, isHls, positionRef.current);
      castVideo.current?.pause();
      setCastOpen(false);
      notify('已发送到 Google Cast', 'success');
    } catch (caught) {
      setCastError(caught instanceof Error ? caught.message : '未能发起 Google Cast，请检查设备和媒体格式。');
    } finally {
      setCasting('');
    }
  };

  const castTo = async (target: CastTarget) => {
    const direct = target.protocol === 'dlna' ? networkStream() : playableUrl;
    if (!direct) {
      notify('当前线路没有可投屏的直链', 'error');
      return;
    }
    setCasting(target.id);
    try {
      await api.castSend({
        targetId: target.id,
        url: direct,
        headers,
        title: detail?.vod_name || initialName,
        episode: initialEp,
        poster: detail?.vod_pic,
        position: positionRef.current,
        hls: isHls,
      });
      castVideo.current?.pause();
      notify(`已发送到 ${target.name}`, 'success');
      setCastOpen(false);
    } catch (caught) {
      notify((caught as Error).message, 'error');
    } finally {
      setCasting('');
    }
  };

  const onProgress = useMemo(
    () => (position: number, duration: number) => {
      positionRef.current = position;
      void saveProgress(position, duration);
    },
    [saveProgress],
  );

  const goNext = useMemo(
    () => () => {
      if (!hasNext) return;
      const next = buildEpisodeUrl(sourceIndex, episodeIndex + 1);
      if (next) navigate(next, { replace: true });
    },
    [hasNext, sourceIndex, episodeIndex, navigate],
  );

  const onEnded = useMemo(
    () => () => {
      if (settings.playback.autoPlayNext && hasNext) {
        goNext();
      }
    },
    [settings.playback.autoPlayNext, hasNext, goNext],
  );

  const onBack = () => navigate(`/title/${encodeURIComponent(source)}/${encodeURIComponent(id)}`);

  if (!playId && loading) return <div className="watch-loading"><Spinner label="正在准备播放…" /></div>;

  if (error) {
    return (
      <div className="watch-error">
        <Empty
          icon={<TriangleAlert size={26} />}
          title="播放失败"
          description={error}
          action={{ label: '返回详情', onClick: onBack }}
        />
      </div>
    );
  }

  if (loading && !play) {
    return <div className="watch-loading"><Spinner label="正在请求播放地址…" /></div>;
  }

  const needsParse = parsePage;

  return (
    <div className="watch">
      <div className="watch__stage">
        {streamSrc ? (
          <Player
            key={`${playId}-${urlIndex}-${useProxy}`}
            src={streamSrc}
            isHls={isHls}
            title={detail?.vod_name || initialName}
            subtitle={initialEp}
            startTime={resumeApplied ? resumeTime : 0}
            poster={detail?.vod_pic ? imageUrl(detail.vod_pic, settings.imageProxy) : undefined}
            hasNext={hasNext}
            onBack={onBack}
            onProgress={onProgress}
            onEnded={onEnded}
            onNext={goNext}
            onCast={playableUrl ? (position, video) => {
              positionRef.current = position;
              castVideo.current = video;
              if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
              void openCast();
            } : undefined}
          />
        ) : (
          <div className="watch__no-source">
            <TriangleAlert size={26} />
            <h2>{needsParse ? '这条线路需要嗅探解析' : '没有拿到可播放的直链'}</h2>
            <p>
              {needsParse
                ? '当前线路返回的是播放页面而不是媒体文件。这个片源通常还有 m3u8 直链线路，请在详情页或右侧选集里切换线路。'
                : '片源没有返回有效 URL，可能是线路失效、需要登录，或者需要配置片源环境变量。'}
            </p>
            <div className="watch__no-source-actions">
              <button type="button" className="btn btn--ghost" onClick={onBack}>返回详情</button>
              {activeUrl && (
                <a className="btn btn--primary" href={activeUrl} target="_blank" rel="noreferrer">
                  <Link2 size={15} /> 打开原始页面
                </a>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="watch__below">
        <div className="watch__info">
          <button type="button" className="back-link" onClick={onBack}>
            <ArrowLeft size={16} /> 返回详情
          </button>
          <h1>{detail?.vod_name || initialName}</h1>
          <div className="watch__meta">
            <span>{initialEp}</span>
            {line?.name && <span>{line.name}</span>}
            {detail?.vod_year && <span>{detail.vod_year}</span>}
            {detail?.type_name && <span>{detail.type_name}</span>}
          </div>
          <div className="watch__chips">
            {urls.map((item, index) => (
              <button
                key={`${item.url}-${index}`}
                type="button"
                className={index === urlIndex ? 'is-active' : ''}
                onClick={() => setUrlIndex(index)}
              >
                {item.name || `线路 ${index + 1}`}
              </button>
            ))}
            <button
              type="button"
              className={useProxy ? 'is-active' : ''}
              onClick={() => setUseProxy((value) => !value)}
              title="通过 Hub 代理请求，可携带 Referer / UA 并绕过 CORS"
            >
              <ShieldCheck size={13} /> {useProxy ? 'Hub 代理' : '直连'}
            </button>
          </div>
        </div>

        <aside className="watch__episodes">
          <header>
            <div>
              <ListVideo size={16} />
              <strong>选集</strong>
              <span>{episodes.length ? `${episodes.length} 集` : '暂无剧集'}</span>
            </div>
            <button type="button" className="icon-btn" onClick={() => setShowEpisodes((value) => !value)} aria-label="展开选集">
              <ChevronRight size={16} className={showEpisodes ? 'is-open' : ''} />
            </button>
          </header>
          {showEpisodes && (
            <>
              <div className="watch__lines">
                {(detail?.vod_play_sources || []).map((item, index) => (
                  <button
                    key={`${item.name}-${index}`}
                    type="button"
                    className={index === sourceIndex ? 'is-active' : ''}
                    onClick={() => {
                      const target = item.episodes[0];
                      if (!target) return;
                      const search = new URLSearchParams({
                        source,
                        id,
                        playId: target.playId,
                        name: detail?.vod_name || initialName,
                        ep: target.name,
                        si: String(index),
                        ei: '0',
                      });
                      navigate(`/watch?${search.toString()}`);
                    }}
                  >
                    {item.name}
                  </button>
                ))}
              </div>
              <div className="watch__ep-list">
                {episodes.map((episode, index) => (
                  <button
                    key={`${episode.playId}-${index}`}
                    type="button"
                    className={index === episodeIndex ? 'is-active' : ''}
                    onClick={() => {
                      const next = buildEpisodeUrl(sourceIndex, index);
                      if (next) navigate(next);
                    }}
                  >
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    {episode.name}
                  </button>
                ))}
                {episodes.length === 0 && <p>片源没有返回剧集列表。</p>}
              </div>
            </>
          )}
        </aside>
      </div>
      <Modal
        open={castOpen}
        title="投屏到电视"
        subtitle="请让发送端与投屏设备连接同一局域网。"
        onClose={() => setCastOpen(false)}
        width="sm"
      >
        <div className="cast-list">
          {castVideo.current?.webkitShowPlaybackTargetPicker && (
            <button type="button" className="cast-target" disabled={Boolean(casting)}
              onClick={() => castVideo.current?.webkitShowPlaybackTargetPicker?.()}>
              <Cast size={18} /><span><strong>AirPlay</strong><small>选择 Apple TV 或兼容设备</small></span><em>选择设备</em>
            </button>
          )}
          {googleAvailable && (
            <button type="button" className="cast-target" disabled={Boolean(casting)} onClick={() => { void castWithGoogle(); }}>
              <Cast size={18} /><span><strong>Google Cast</strong><small>选择 Chromecast 或内置 Cast 的电视</small></span>
              {casting === 'google' ? <span className="spinner" /> : <em>选择设备</em>}
            </button>
          )}
          {castTargets.map((target) => (
            <button key={target.id} type="button" className="cast-target" disabled={Boolean(casting)}
              onClick={() => { void castTo(target); }}>
              <Cast size={18} /><span><strong>{target.name}</strong><small>{target.protocol === 'dlna' ? 'DLNA · 内置接收器' : '极光影视 · APP 接收器'}</small></span>
              {casting === target.id ? <span className="spinner" /> : <em>投屏</em>}
            </button>
          ))}
        </div>
        {castLoading && <div className="cast-empty"><span className="spinner" /> 正在搜索局域网设备…</div>}
        {!castLoading && castTargets.length === 0 && (
          <div className="cast-empty">
            <Radio size={25} />
            <strong>没有发现 DLNA 或极光影视接收器</strong>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => { void openCast(); }}>重新搜索</button>
          </div>
        )}
        {castError && <p role="alert" className="collection__note">{castError}</p>}

      </Modal>
    </div>
  );
}
