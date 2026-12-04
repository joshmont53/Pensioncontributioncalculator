import { Button } from '../../components/ui/button';
import { useAuth } from '../auth/AuthProvider';

/** Placeholder until Phase 1 adds the client list. */
export default function CashFlowHomePage() {
  const { user, signOut } = useAuth();

  return (
    <div className="min-h-full bg-[#faf9f6] px-6 py-12 md:px-10">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-8 gap-4">
          <h1 className="text-2xl font-semibold text-[#1a1a18]">Cash Flow Modeller</h1>
          <div className="flex items-center gap-3 text-sm text-[#8a8a84]">
            <span>
              Signed in as <span className="text-[#1a1a18]">{user?.email}</span>
            </span>
            <Button variant="outline" size="sm" onClick={() => signOut()}>
              Sign out
            </Button>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-black/8 shadow-sm p-8 text-sm text-[#8a8a84]">
          Clients and cases will appear here.
        </div>
      </div>
    </div>
  );
}
