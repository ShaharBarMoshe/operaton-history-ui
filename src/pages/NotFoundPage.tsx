import { Link } from 'react-router';
import { usePageTitle } from '@/lib/usePageTitle';

export function NotFoundPage({ message }: { message?: string }) {
  usePageTitle('Not found');
  return (
    <div className="panel panel-state not-found" data-testid="not-found">
      <h1 className="page__title">Nothing here</h1>
      <p className="panel-state__hint">{message ?? 'This address does not match any page.'}</p>
      <Link to="/" className="button">
        Go to the overview
      </Link>
    </div>
  );
}
