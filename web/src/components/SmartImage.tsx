import { useMemo, useState } from 'react';
import { imageUrl } from '../lib/api';
import { useApp } from '../context/AppContext';
import { cn, initials } from '../lib/format';

interface SmartImageProps {
  src?: string;
  alt: string;
  className?: string;
  referer?: string;
  eager?: boolean;
  fallbackSeed?: string;
}

function palette(seed: string): [string, string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hash % 360;
  return [`hsl(${hue} 38% 16%)`, `hsl(${(hue + 52) % 360} 42% 30%)`, `hsl(${(hue + 12) % 360} 70% 72%)`];
}

export default function SmartImage({ src, alt, className, referer, eager, fallbackSeed }: SmartImageProps) {
  const { settings } = useApp();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const resolved = useMemo(() => imageUrl(src, settings.imageProxy, referer), [src, settings.imageProxy, referer]);
  const paletteColors = useMemo(() => palette(fallbackSeed || alt || 'aurora'), [fallbackSeed, alt]);

  if (!src || failed) {
    return (
      <div
        className={cn('smart-image smart-image--fallback', className)}
        style={{
          background: `radial-gradient(120% 90% at 20% 10%, ${paletteColors[2]}33, transparent 55%), linear-gradient(145deg, ${paletteColors[0]}, ${paletteColors[1]})`,
        }}
        aria-label={alt}
        role="img"
      >
        <span className="smart-image__initials">{initials(alt)}</span>
      </div>
    );
  }

  return (
    <div className={cn('smart-image', className, loaded && 'is-loaded')}>
      {!loaded && <span className="smart-image__shimmer" />}
      <img
        src={resolved}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        draggable={false}
      />
    </div>
  );
}
