import { adminSchema } from '@chakam/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';

import { ApiError, request } from './api';
import { Logo } from './Logo';
import { Reconciliation } from './Reconciliation';

export function App() {
  const queryClient = useQueryClient();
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
        <a href="/" aria-current="page">
          Reconciliation
        </a>
        <div className="who">
          <span>{me.data.username}</span>
          <button onClick={signOut}>Sign out</button>
        </div>
      </nav>
      <Reconciliation />
    </div>
  );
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
