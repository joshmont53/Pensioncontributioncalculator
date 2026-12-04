import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { useAuth } from '../auth/AuthProvider';

export default function CashFlowLoginPage() {
  const { status, sendMagicLink, nextAfterSignIn } = useAuth();
  const location = useLocation();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Supabase puts an error here if the link was expired or already used.
  const linkError = params.get('error_description');
  const from = (location.state as { from?: string } | null)?.from;

  if (status === 'signed-in') return <Navigate to={nextAfterSignIn()} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    const result = await sendMagicLink(email, from);
    setSending(false);
    if (result.error) setError(result.error);
    else setSentTo(email.trim());
  }

  return (
    <div className="min-h-full bg-[#faf9f6] px-6 py-16">
      <div className="max-w-sm mx-auto bg-white rounded-2xl border border-black/8 shadow-sm p-8">
        <h1 className="text-xl font-semibold text-[#1a1a18] mb-1">Cash Flow Modeller</h1>
        <p className="text-sm text-[#8a8a84] mb-6">Sign in to see your clients and cases.</p>

        {status === 'loading' && <p className="text-sm text-[#8a8a84]">Checking sign-in…</p>}

        {status === 'unconfigured' && (
          <p className="text-sm text-red-700">
            Sign-in isn't configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.
          </p>
        )}

        {status === 'signed-out' && sentTo && (
          <div className="text-sm text-[#1a1a18] space-y-3">
            <p>
              Check your inbox. If <strong>{sentTo}</strong> has an account, a sign-in link is on its way.
            </p>
            <p className="text-[#8a8a84]">Open the link in this browser. It expires after an hour.</p>
            <Button variant="link" className="px-0" onClick={() => setSentTo(null)}>
              Use a different email
            </Button>
          </div>
        )}

        {status === 'signed-out' && !sentTo && (
          <form onSubmit={onSubmit} className="space-y-4">
            {linkError && (
              <p role="alert" className="text-sm text-red-700">
                That sign-in link didn't work ({linkError}). Request a new one.
              </p>
            )}
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
            <Button type="submit" disabled={sending} className="w-full bg-[#1d4e3a] hover:bg-[#1d4e3a]/90 text-white">
              {sending ? 'Sending…' : 'Email me a sign-in link'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
