import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, MoveRight } from 'lucide-react';

interface RowProps {
  title: string;
  eyebrow?: string;
  moreHref?: string;
  moreLabel?: string;
  children: React.ReactNode;
  dense?: boolean;
}

export function Row({ title, eyebrow, moreHref, moreLabel = '查看全部', children, dense }: RowProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const scroll = (direction: -1 | 1) => {
    const node = scroller.current;
    if (!node) return;
    node.scrollBy({ left: direction * node.clientWidth * 0.82, behavior: 'smooth' });
  };

  return (
    <section className={dense ? 'row row--dense' : 'row'}>
      <div className="row__head">
        <div>
          {eyebrow && <span className="row__eyebrow">{eyebrow}</span>}
          <h2>{title}</h2>
        </div>
        <div className="row__actions">
          {moreHref && (
            <Link to={moreHref} className="row__more">
              {moreLabel} <MoveRight size={15} />
            </Link>
          )}
          <button type="button" className="rail-btn" onClick={() => scroll(-1)} aria-label="向左滚动">
            <ChevronLeft size={18} />
          </button>
          <button type="button" className="rail-btn" onClick={() => scroll(1)} aria-label="向右滚动">
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      <div className="row__scroller" ref={scroller}>
        {children}
      </div>
    </section>
  );
}

export default Row;
