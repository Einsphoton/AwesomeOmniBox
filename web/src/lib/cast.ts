interface MediaMetadata {
  title: string;
  subtitle?: string;
}

interface MediaInfo {
  metadata?: MediaMetadata;
}

interface CastContext {
  setOptions: (options: object) => void;
  getCurrentSession: () => { loadMedia(request: object): Promise<unknown> } | null;
  requestSession: () => Promise<void>;
}

interface CastWindow extends Window {
  __onGCastApiAvailable?: (available: boolean) => void;
  cast?: { framework: { CastContext: { getInstance(): CastContext } } };
  chrome?: { cast?: {
    AutoJoinPolicy: { ORIGIN_SCOPED: string };
    media: {
      DEFAULT_MEDIA_RECEIVER_APP_ID: string;
      GenericMediaMetadata: new () => MediaMetadata;
      MediaInfo: new (url: string, mime: string) => MediaInfo;
      LoadRequest: new (media: MediaInfo) => { currentTime: number };
    };
  } };
}

export type AirPlayVideo = HTMLVideoElement & { webkitShowPlaybackTargetPicker?: () => void };

let initialization: Promise<boolean> | undefined;

export function prepareGoogleCast(): Promise<boolean> {
  if (!window.isSecureContext || !/(Chrome|Chromium)\//.test(navigator.userAgent)) return Promise.resolve(false);
  const host = window as CastWindow;
  initialization ??= new Promise((resolve) => {
    const script = document.createElement('script');
    const finish = (available: boolean) => {
      clearTimeout(timer);
      resolve(available);
    };
    const timer = window.setTimeout(() => finish(false), 6000);
    host.__onGCastApiAvailable = (available) => {
      const sdk = host.chrome?.cast;
      const context = host.cast?.framework.CastContext.getInstance();
      if (!available || !sdk || !context) { finish(false); return; }
      context.setOptions({
        receiverApplicationId: sdk.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
        autoJoinPolicy: sdk.AutoJoinPolicy.ORIGIN_SCOPED,
      });
      finish(true);
    };
    script.onerror = () => finish(false);
    script.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
    script.async = true;
    document.head.appendChild(script);
  });
  return initialization;
}

export async function googleCast(url: string, title: string, episode: string, hls: boolean, position: number) {
  const host = window as CastWindow;
  const sdk = host.chrome?.cast;
  const context = host.cast?.framework.CastContext.getInstance();
  if (!sdk || !context) throw new Error('Google Cast 目前不可用');
  if (!context.getCurrentSession()) await context.requestSession();
  const session = context.getCurrentSession();
  if (!session) throw new Error('没有连接到 Google Cast 设备');
  const mime = hls ? 'application/vnd.apple.mpegurl' : /\.webm(?:[?#]|$)/i.test(url) ? 'video/webm' : 'video/mp4';
  const info = new sdk.media.MediaInfo(url, mime);
  const metadata = new sdk.media.GenericMediaMetadata();
  metadata.title = title;
  if (episode) metadata.subtitle = episode;
  info.metadata = metadata;
  const request = new sdk.media.LoadRequest(info);
  request.currentTime = Math.max(0, position);
  await session.loadMedia(request);
}
