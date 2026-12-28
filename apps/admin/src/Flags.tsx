import {
  flagListSchema,
  formatDate,
  formatNaira,
  formatTime,
  lagosDay,
  type Flag,
  type FlagReason,
  type FlagResult,
} from '@chakam/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { request } from './api';

type Show = 'waiting' | 'reviewed';

export function useFlags(show: Show) {
  return useQuery({
    queryKey: ['flags', show],
    queryFn: async () => flagListSchema.parse(await request(`/flags?show=${show}`)),
    refetchInterval: 30_000,
  });
}

const titles: Record<FlagReason['kind'], string> = {
  large_payment: 'Much larger than usual',
  many_payments: 'Many payments from one sender',
  new_bank_account: 'Withdrawal soon after a new bank account',
};

const when = (at: string) => `${formatDate(lagosDay(at))}, ${formatTime(at)}`;

function explain(reason: FlagReason): string {
  switch (reason.kind) {
    case 'large_payment':
      return `${reason.senderName} paid ${formatNaira(reason.amountKobo)} on ${when(reason.paidAt)}. This shop usually gets about ${formatNaira(reason.usualKobo)}.`;
    case 'many_payments':
      return `${reason.senderName} (${reason.senderBank}) paid ${reason.count} times, ${formatNaira(reason.totalKobo)} in all. The first was ${when(reason.from)} and the last was ${when(reason.to)}.`;
    case 'new_bank_account':
      return `${formatNaira(reason.amountKobo)} was sent to ${reason.account} on ${when(reason.withdrawnAt)}. The account was changed on ${when(reason.changedAt)}. Before that, money went to ${reason.before}.`;
  }
}

/** Things for a person to look at. Nothing here stops, holds or returns any money. */
export function Flags() {
  const [show, setShow] = useState<Show>('waiting');
  const { data, error, refetch } = useFlags(show);

  return (
    <main>
      <header>
        <h1>Flagged payments</h1>
        <div className="tabs">
          <button aria-pressed={show === 'waiting'} onClick={() => setShow('waiting')}>
            To review
          </button>
          <button aria-pressed={show === 'reviewed'} onClick={() => setShow('reviewed')}>
            Reviewed
          </button>
        </div>
      </header>
      <p className="muted">
        A flag means “please look”, not “this is fraud”. The money has already moved as normal, and
        the shop is not told.
      </p>
      {error && (
        <p role="alert" className="card">
          {error.message} <button onClick={() => refetch()}>Try again</button>
        </p>
      )}
      {!data && !error && <p className="card muted">Looking for flags.</p>}
      {data?.flags.length === 0 && (
        <p className="card muted">
          {show === 'waiting' ? 'Nothing to review.' : 'Nothing has been reviewed yet.'}
        </p>
      )}
      {data?.flags.map((flag) => (
        <Card key={flag.id} flag={flag} />
      ))}
      {show === 'waiting' && data && data.waiting > data.flags.length && (
        <p className="muted">And {data.waiting - data.flags.length} more after these.</p>
      )}
    </main>
  );
}

function Card({ flag }: { flag: Flag }) {
  return (
    <article className="card flag">
      <h2 className="warn">{titles[flag.reason.kind]}</h2>
      <p>
        <b>{flag.shop}.</b> {explain(flag.reason)}
      </p>
      {flag.review ? (
        <p className="muted">
          <b className={flag.review.result === 'fine' ? 'landed' : 'warn'}>
            {flag.review.result === 'fine' ? 'Looks fine' : 'Suspicious'}
          </b>
          , said {flag.review.by} on {when(flag.review.at)}.
          {flag.review.note && ` “${flag.review.note}”`}
        </p>
      ) : (
        <Review id={flag.id} />
      )}
    </article>
  );
}

function Review({ id }: { id: string }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const review = useMutation({
    mutationFn: (result: FlagResult) => request(`/flags/${id}/review`, 'POST', { result, note }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['flags'] }),
  });
  const { isPending: busy, error } = review;
  return (
    <>
      <form onSubmit={(event) => event.preventDefault()}>
        <label>
          Note (optional)
          <input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} />
        </label>
        <button type="button" disabled={busy} onClick={() => review.mutate('fine')}>
          Looks fine
        </button>
        <button type="button" disabled={busy} onClick={() => review.mutate('suspicious')}>
          Suspicious
        </button>
      </form>
      {error && (
        <p role="alert" className="warn">
          {error.message}{' '}
          <button onClick={() => queryClient.invalidateQueries()}>Look again</button>
        </p>
      )}
    </>
  );
}
