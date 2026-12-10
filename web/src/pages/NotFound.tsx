import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="notfound">
      <span>404</span>
      <h1>这一格胶片是空的</h1>
      <p>页面可能被移动了，或者链接少了一截。</p>
      <Link to="/" className="btn btn--primary">
        <Compass size={16} /> 回到首页
      </Link>
    </div>
  );
}
