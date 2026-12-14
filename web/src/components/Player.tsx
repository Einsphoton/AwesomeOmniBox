import { useCallback, useEffect, useRef, useState } from 'react';
import Hls, { type Level } from 'hls.js';
import {
  ArrowLeft, Cast, Gauge, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings2, SkipForward, Volume2, VolumeX,
} from 'lucide-react';
import { formatDuration } from '../lib/format';

interface PlayerProps {
  src: string;
  isHls: boolean;
  title: string;
  subtitle?: string;
  startTime?: number;
  poster?: string;
  hasNext?: boolean;
  onBack: () => void;
  onProgress?: (position: number, duration: number) => void;
  onEnded?: () => void;
  onNext?: () => void;
  onCast?: (position: number, video: HTMLVideoElement | null) => void;
}

export default function Player({
  src,
  isHls,
  title,
  subtitle,
  startTime = 0,
  poster,
  hasNext,
  onBack,
  onProgress,
  onEnded,
  onNext,
  onCast,
}: PlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimer = useRef<number | null>(null);
  const lastSaved = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [levels, setLevels] = useState<Level[]>([]);
  const [level, setLevel] = useState(-1);
  const [rate, setRate] = useState(1);
  const [menu, setMenu] = useState<'none' | 'speed' | 'quality'>('none');
  const [seeking, setSeeking] = useState(false);

  const revealControls = useCallback(() => {
    setShowControls(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      if (!videoRef.current?.paused) setShowControls(false);
      setMenu('none');
    }, 3200);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;
    setError('');
    setLoading(true);
    setLevels([]);
    setLevel(-1);

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    let attachedHls = false;
    if (isHls && !video.canPlayType('application/vnd.apple.mpegurl') && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 90,
        maxBufferLength: 40,
      });
      hlsRef.current = hls;
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        setLevels(data.levels || []);
        setLoading(false);
        video.play().catch(() => undefined);
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => setLevel(data.level));
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
          setError('网络中断，正在尝试重新加载…');
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          setError('解码遇到问题，正在尝试恢复…');
        } else {
          setError('播放失败，可能是线路失效或需要额外的请求头。');
          setLoading(false);
        }
      });
      attachedHls = true;
    } else if (isHls && video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = src;
    } else {
      video.src = src;
    }

    const onLoaded = () => {
      setDuration(video.duration || 0);
      setLoading(false);
      if (startTime > 3 && startTime < (video.duration || Infinity) - 5) {
        video.currentTime = startTime;
      }
    };
    const onPlay = () => {
      setPlaying(true);
      revealControls();
    };
    const onPause = () => {
      setPlaying(false);
      setShowControls(true);
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
    const onTime = () => {
      setCurrent(video.currentTime);
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1));
      }
      const now = Date.now();
      if (onProgress && now - lastSaved.current > 5000 && video.currentTime > 1) {
        lastSaved.current = now;
        onProgress(video.currentTime, video.duration || 0);
      }
    };
    const onWaiting = () => setLoading(true);
    const onPlaying = () => {
      setLoading(false);
      setError('');
    };
    const onEnd = () => {
      setPlaying(false);
      setShowControls(true);
      if (onProgress && video.duration) onProgress(video.duration, video.duration);
      onEnded?.();
    };
    const onVolume = () => {
      setVolume(video.volume);
      setMuted(video.muted);
    };

    video.addEventListener('loadedmetadata', onLoaded);
    video.addEventListener('durationchange', onLoaded);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ended', onEnd);
    video.addEventListener('volumechange', onVolume);

    return () => {
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('durationchange', onLoaded);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ended', onEnd);
      video.removeEventListener('volumechange', onVolume);
      if (attachedHls && hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.removeAttribute('src');
      video.load();
    };
  }, [src, isHls, startTime, onProgress, onEnded, revealControls]);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) video.play().catch(() => undefined);
    else video.pause();
    revealControls();
  }, [revealControls]);

  const seek = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + delta));
      revealControls();
    },
    [revealControls],
  );

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    const video = videoRef.current as any;
    if (!container) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    } else if (container.requestFullscreen) {
      await container.requestFullscreen().catch(() => undefined);
    } else if (video?.webkitEnterFullscreen) {
      video.webkitEnterFullscreen();
    }
  }, []);

  const changeVolume = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = value;
    video.muted = value === 0;
  };

  const changeRate = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = value;
    setRate(value);
    setMenu('none');
  };

  const changeLevel = (value: number) => {
    if (hlsRef.current) hlsRef.current.currentLevel = value;
    setLevel(value);
    setMenu('none');
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      switch (event.key) {
        case ' ':
        case 'k':
          event.preventDefault();
          togglePlay();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          seek(-10);
          break;
        case 'ArrowRight':
          event.preventDefault();
          seek(10);
          break;
        case 'ArrowUp':
          event.preventDefault();
          changeVolume(Math.min(1, (videoRef.current?.volume || 0) + 0.1));
          revealControls();
          break;
        case 'ArrowDown':
          event.preventDefault();
          changeVolume(Math.max(0, (videoRef.current?.volume || 0) - 0.1));
          revealControls();
          break;
        case 'f':
          toggleFullscreen();
          break;
        case 'm':
          if (videoRef.current) videoRef.current.muted = !videoRef.current.muted;
          break;
        case 'Escape':
          setMenu('none');
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, seek, toggleFullscreen, revealControls]);

  const progress = duration > 0 ? (current / duration) * 100 : 0;
  const bufferProgress = duration > 0 ? (buffered / duration) * 100 : 0;
  const levelLabel =
    level === -1 ? '自动' : levels[level]?.height ? `${levels[level].height}P` : `线路 ${level + 1}`;

  return (
    <div
      ref={containerRef}
      className={`player ${showControls ? 'is-controls' : ''} ${playing ? 'is-playing' : ''}`}
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      style={poster ? { backgroundImage: `url(${poster})` } : undefined}
    >
      <video
        ref={videoRef}
        className="player__video"
        playsInline
        crossOrigin="anonymous"
        poster={poster}
        onClick={togglePlay}
      />

      <div className="player__top">
        <button type="button" className="player__back" onClick={onBack} aria-label="返回">
          <ArrowLeft size={20} />
        </button>
        <div className="player__title">
          <strong>{title}</strong>
          {subtitle && <span>{subtitle}</span>}
        </div>
        <div className="player__live">
          <i /> AURORA PLAYER
        </div>
      </div>

      {loading && (
        <div className="player__loading">
          <span className="spinner spinner--light" />
          <span>正在缓冲…</span>
        </div>
      )}

      {error && (
        <div className="player__error">
          <p>{error}</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => videoRef.current?.load()}>
            重试
          </button>
        </div>
      )}

      <button type="button" className="player__center" onClick={togglePlay} aria-label={playing ? '暂停' : '播放'}>
        {!playing && <Play size={36} fill="currentColor" />}
      </button>

      <div className="player__bottom" onClick={(event) => event.stopPropagation()}>
        <div className="player__timeline">
          <span className="player__buffer" style={{ width: `${bufferProgress}%` }} />
          <span className="player__elapsed" style={{ width: `${progress}%` }} />
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={current}
            aria-label="播放进度"
            onChange={(event) => {
              const value = Number(event.target.value);
              setSeeking(true);
              setCurrent(value);
              if (videoRef.current) videoRef.current.currentTime = value;
            }}
            onMouseUp={() => setSeeking(false)}
            onTouchEnd={() => setSeeking(false)}
          />
        </div>

        <div className="player__controls">
          <div className="player__controls-left">
            <button type="button" className="pbtn" onClick={togglePlay} aria-label={playing ? '暂停' : '播放'}>
              {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            <button type="button" className="pbtn pbtn--small" onClick={() => seek(-10)} aria-label="后退十秒">
              <RotateCcw size={16} />
            </button>
            <button type="button" className="pbtn pbtn--small" onClick={() => seek(10)} aria-label="前进十秒">
              <RotateCw size={16} />
            </button>
            <div className="player__volume">
              <button
                type="button"
                className="pbtn pbtn--small"
                onClick={() => {
                  if (videoRef.current) videoRef.current.muted = !videoRef.current.muted;
                }}
                aria-label="静音"
              >
                {muted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                aria-label="音量"
              />
            </div>
            <span className="player__time">
              {formatDuration(current)} <i>/</i> {formatDuration(duration)}
            </span>
          </div>

          <div className="player__controls-right">
            {onCast && (
              <button type="button" className="pbtn pbtn--small" onClick={() => onCast(videoRef.current?.currentTime ?? current, videoRef.current)} title="投屏到电视">
                <Cast size={17} />
              </button>
            )}
            {hasNext && (
              <button type="button" className="pbtn pbtn--small" onClick={onNext} title="下一集">
                <SkipForward size={17} />
              </button>
            )}
            <div className="player__menu-wrap">
              <button type="button" className="pbtn pbtn--text" onClick={() => setMenu(menu === 'speed' ? 'none' : 'speed')}>
                <Gauge size={16} /> {rate === 1 ? '倍速' : `${rate}x`}
              </button>
              {menu === 'speed' && (
                <div className="player__menu">
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => (
                    <button
                      type="button"
                      key={value}
                      className={rate === value ? 'is-active' : ''}
                      onClick={() => changeRate(value)}
                    >
                      {value === 1 ? '正常' : `${value}x`}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {levels.length > 1 && (
              <div className="player__menu-wrap">
                <button type="button" className="pbtn pbtn--text" onClick={() => setMenu(menu === 'quality' ? 'none' : 'quality')}>
                  <Settings2 size={16} /> {levelLabel}
                </button>
                {menu === 'quality' && (
                  <div className="player__menu player__menu--quality">
                    <button type="button" className={level === -1 ? 'is-active' : ''} onClick={() => changeLevel(-1)}>
                      自动
                    </button>
                    {levels.map((item, index) => (
                      <button
                        type="button"
                        key={`${item.height}-${index}`}
                        className={level === index ? 'is-active' : ''}
                        onClick={() => changeLevel(index)}
                      >
                        {item.height ? `${item.height}P` : `线路 ${index + 1}`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button type="button" className="pbtn pbtn--small" onClick={toggleFullscreen} aria-label="全屏">
              {fullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          </div>
        </div>
      </div>

      {seeking && <span className="player__seek-hint">{formatDuration(current)}</span>}
    </div>
  );
}
