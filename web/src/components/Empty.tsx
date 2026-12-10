import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';

interface EmptyProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: { label: string; to?: string; onClick?: () => void };
}

export default function Empty({ icon, title, description, action }: EmptyProps) {
  return (
    <div className="empty">
      <span className="empty__icon">{icon || <Inbox size={26} />}</span>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {action &&
        (action.to ? (
          <Link to={action.to} className="btn btn--primary btn--sm">
            {action.label}
          </Link>
        ) : (
          <button type="button" className="btn btn--primary btn--sm" onClick={action.onClick}>
            {action.label}
          </button>
        ))}
    </div>
  );
}
