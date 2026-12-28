import { adminSchema } from '@chakam/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';

import { ApiError, request } from './api';
import { Flags, useFlags } from './Flags';
import { Logo } from './Logo';
import { Reconciliation } from './Reconciliation';

export function App() {
  const queryClient = useQueryClient();
  const page = usePage();
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return adminSchema.parse(await request('/me'));
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });

  if (me.isPending) return null;
  if (me.error) {
    return (
      <main className="sign-in">
        <p role="alert">{me.error.message}</p>
        <button className="yellow" onClick={() => me.refetch()}>
          Try again
        </button>
      </main>
    );
  }
  if (!me.data) return <SignIn onDone={() => me.refetch()} />;

  async function signOut() {
    await request('/sign-out', 'POST').catch(() => {});
    // The next person must not see what this one was looking at.
    queryClient.clear();
    await me.refetch();
  }

  return (
    <div className="layout">
      <nav>
        <Logo />
        <a href="#" aria-current={page === 'reconciliation' ? 'page' : undefined}>
          Reconciliation
        </a>
        <a href="#flags" aria-current={page === 'flags' ? 'page' : undefined}>
          Flagged payments
          <Waiting />
        </a>
        <div className="who">
          <span>{me.data.username}</span>
          <button onClick={signOut}>Sign out</button>
        </div>
      </nav>
      {page === 'flags' ? <Flags /> : <Reconciliation />}
    </div>
  );
}

const readPage = () => (window.location.hash === '#flags' ? 'flags' : 'reconciliation');

/** The page is in the address, so Back and reload work. */
function usePage() {
  const [page, setPage] = useState(readPage);
  useEffect(() => {
    const changed = () => setPage(readPage());
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return page;
}

function Waiting() {
  const count = useFlags('waiting').data?.waiting;
  return count ? <span className="count">{count}</span> : null;
}

function SignIn({ onDone }: { onDone: () => Promise<unknown> }) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(undefined);
    try {
      await request('/sign-in', 'POST', Object.fromEntries(form));
      await onDone();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="sign-in">
      <Logo />
      <h1>Admin</h1>
      <form onSubmit={submit}>
        <label>
          Name
          <input name="username" autoComplete="username" autoCapitalize="none" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
        <button className="yellow" disabled={busy}>
          Sign in
        </button>
      </form>
    </main>
  );
}
