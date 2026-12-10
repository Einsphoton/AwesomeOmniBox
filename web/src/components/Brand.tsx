import { Link } from 'react-router-dom';

export default function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className={compact ? 'brand brand--compact' : 'brand'} aria-label="极光影视首页">
      <span className="brand__mark" aria-hidden="true">
        <span className="brand__beam" />
        <span className="brand__dot" />
      </span>
      {!compact && (
        <span className="brand__text">
          <strong>极光影视</strong>
          <small>AURORA</small>
        </span>
      )}
    </Link>
  );
}
