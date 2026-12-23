import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';

import { useAuth } from '../shared/auth.jsx';
import { HOME_BY_ROLE } from './navigation.js';
import { Alert, BlockSkeleton, Card, PageHeader } from '../shared/ui.jsx';

export default function RequireRole({ roles, children }) {
  const auth = useAuth();
  const location = useLocation();

  if (auth.status === 'loading') {
    return (
      <div className="page" aria-hidden="true">
        <span
          className="skeleton skeleton-cell"
          style={{ width: '220px', height: '30px', marginBottom: '18px' }}
        />
        <Card>
          <BlockSkeleton lines={5} />
        </Card>
      </div>
    );
  }
  if (auth.status === 'anonymous') {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  }
  if (!roles.includes(auth.user.role)) {
    const home = HOME_BY_ROLE[auth.user.role] ?? '/';
    return (
      <div className="page">
        <PageHeader
          breadcrumb="Access"
          title="Access denied"
          context="Your staff role cannot open this area."
        />
        <Card>
          <Alert tone="conflict" title="This route is not available for your role">
            <Link className="link-button" to={home}>
              Go to your home page
            </Link>
          </Alert>
        </Card>
      </div>
    );
  }
  return children ?? <Outlet />;
}
