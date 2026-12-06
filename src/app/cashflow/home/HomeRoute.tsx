import type { ReactNode } from 'react';
import { LoadingState } from '../../kit';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { RepositoryProvider } from '../data/RepositoryProvider';
import { HomeDashboard } from './HomeDashboard';

/**
 * `/` for someone who may be signed in (FAT-156). Loaded on demand (it brings Supabase with it), only when
 * the browser has a stored session, so public visitors never download it. Signed in, it shows Home; signed
 * out (e.g. the session has expired), the public calculator page it was given.
 */
export default function HomeRoute({ signedOut }: { signedOut: ReactNode }) {
  return (
    <AuthProvider>
      <RepositoryProvider>
        <Inner signedOut={signedOut} />
      </RepositoryProvider>
    </AuthProvider>
  );
}

function Inner({ signedOut }: { signedOut: ReactNode }) {
  const { status } = useAuth();
  if (status === 'loading') return <div className="px-8 py-8"><LoadingState /></div>;
  if (status === 'signed-in') return <HomeDashboard />;
  return <>{signedOut}</>;
}
