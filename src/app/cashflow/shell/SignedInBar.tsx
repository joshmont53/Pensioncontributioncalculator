import { useLocation } from 'react-router';
import { AuthProvider } from '../auth/AuthProvider';
import { RepositoryProvider } from '../data/RepositoryProvider';
import { AccountBar } from './AccountBar';

/**
 * The top bar for someone who may be signed in. Loaded on demand (it brings
 * Supabase with it). Has its own auth and repository providers, which share
 * the one Supabase client with the cash flow area, so signing out here signs
 * out there too.
 */
export default function SignedInBar() {
  useLocation(); // re-render on navigation
  return (
    <AuthProvider>
      <RepositoryProvider>
        <AccountBar />
      </RepositoryProvider>
    </AuthProvider>
  );
}
