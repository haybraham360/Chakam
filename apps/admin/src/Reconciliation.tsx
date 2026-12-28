import {
  addDays,
  formatDate,
  formatNaira,
  formatTime,
  formatWeekday,
  lagosDay,
  reconcileReplySchema,
  type LedgerChecks,
  type ReconcileItem,
  type ReconcileResult,
  type ReconcileRun,
} from '@chakam/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useState } from 'react';

import { request } from './api';
import { explainGap } from './gap';

const words: Record<ReconcileResult, string> = {
  match: 'Match',
  missing_in_ours: 'Missing in our records',
  missing_at_provider: 'Missing at provider',
  different_amount: 'Different amount',
};

/** Screen 23 */
export function Reconciliation() {
  const queryClient = useQueryClient();
  const [yesterday] = useState(() => addDays(lagosDay(Date.now()), -1));
  const [day, setDay] = useState(yesterday);
  const key = ['reconciliation', day];
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => reconcileReplySchema.parse(await request(`/reconciliation/${day}`)),
  });

  const change = useMutation({
    mutationFn: async ({ path, body }: { day: string; path: string; body?: object }) =>
      reconcileReplySchema.parse(await request(path, 'POST', body)),
    // Under the day it was for, in case they have moved to another one meanwhile.
    onSuccess: (reply, sent) => queryClient.setQueryData(['reconciliation', sent.day], reply),
    // Signed out, or someone else changed it. Look again.
    onError: () => queryClient.invalidateQueries(),
  });
  const run = () => change.mutate({ day, path: `/reconciliation/${day}/run` });
  const recover = (reference: string) =>
    change.mutate({ day, path: `/reconciliation/${day}/recover`, body: { reference } });

  function move(next: string) {
    if (!next || next > yesterday) return;
    change.reset();
    setDay(next);
  }

  const latest = data?.run;
  return (
    <main>
      <header>
        <div>
          <h1>Reconciliation</h1>
          <div className="days">
            <button aria-label="Earlier day" onClick={() => move(addDays(day, -1))}>
              ‹
            </button>
            <label>
              <span>{formatWeekday(day)}</span>
              <input
                type="date"
                aria-label="Day"
                value={day}
                max={yesterday}
                onChange={(event) => move(event.target.value)}
              />
            </label>
            <button
              aria-label="Later day"
              disabled={day >= yesterday}
              onClick={() => move(addDays(day, 1))}
            >
              ›
            </button>
          </div>
        </div>
        <button className="yellow" disabled={change.isPending} onClick={run}>
          {change.isPending ? 'Checking…' : latest ? 'Run again' : 'Run now'}
        </button>
      </header>

      {change.error && (
        <p role="alert" className="warn">
          {change.error.message}
        </p>
      )}
      {latest ? (
        // The key closes any open row when the day changes.
        <Run key={day} run={latest} busy={change.isPending} onRecover={recover} />
      ) : error ? (
        <p role="alert" className="card">
          {error.message} <button onClick={() => refetch()}>Try again</button>
        </p>
      ) : (
        <p className="card muted">
          {data ? 'This day has not been checked yet.' : 'Looking for the results.'}
        </p>
      )}
    </main>
  );
}

type RunProps = { run: ReconcileRun; busy: boolean; onRecover: (reference: string) => void };

function Run({ run, busy, onRecover }: RunProps) {
  const { match, ...problems } = run.counts;
  const attention = Object.values(problems).reduce((total, count) => total + count, 0);
  const gap = Math.abs(run.providerKobo - run.ledgerKobo);
  const hidden = match + attention - run.items.length;
  const [open, setOpen] = useState<string>();

  return (
    <>
      <div className="tiles">
        <Tile label="Checked" value={String(match + attention)} />
        <Tile label="Match" value={String(match)} tone="landed" />
        <Tile
          label="Need attention"
          value={String(attention)}
          tone={attention ? 'warn' : undefined}
        />
        <Tile label="Difference" value={formatNaira(gap)} tone={gap ? 'warn' : undefined} />
      </div>

      {run.items.length === 0 ? (
        <p className="card muted">Nobody paid on this day.</p>
      ) : (
        <div className="card table">
          <table>
            <thead>
              <tr>
                <th>Reference</th>
                <th className="money">Provider says</th>
                <th className="money">Our ledger says</th>
                <th>Result</th>
                <th className="money">Action</th>
              </tr>
            </thead>
            <tbody>
              {run.items.map((item) => (
                <Fragment key={item.reference}>
                  <tr>
                    <td className="strong">{item.reference}</td>
                    <Money kobo={item.providerKobo} />
                    <Money kobo={item.ledgerKobo} />
                    <td className={`strong ${item.result === 'match' ? 'landed' : 'warn'}`}>
                      {words[item.result]}
                    </td>
                    <td className="money muted">
                      {item.result === 'match' ? (
                        'None needed'
                      ) : (
                        <button
                          aria-expanded={open === item.reference}
                          onClick={() =>
                            setOpen(open === item.reference ? undefined : item.reference)
                          }
                        >
                          {open === item.reference ? 'Close' : 'Investigate'}
                        </button>
                      )}
                    </td>
                  </tr>
                  {open === item.reference && item.result !== 'match' && (
                    <tr>
                      <td colSpan={5} className="details">
                        <Details item={item} busy={busy} onRecover={onRecover} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {hidden > 0 && <p className="muted">And {hidden} more that match.</p>}
        </div>
      )}
      <p className="muted">{explainGap(run)}</p>

      <Ledger ledger={run.ledger} />
      <p className="muted">
        Checked {formatDate(lagosDay(run.ranAt))}, {formatTime(run.ranAt)}, by{' '}
        {run.ranBy ?? 'the nightly job'}.
      </p>
    </>
  );
}

type TileProps = { label: string; value: string; tone?: 'landed' | 'warn' };

const Tile = ({ label, value, tone = undefined }: TileProps) => (
  <div className="tile">
    <span className="muted">{label}</span>
    <strong className={tone}>{value}</strong>
  </div>
);

const Money = ({ kobo }: { kobo: number | null }) => (
  <td className="money">{kobo === null ? 'Missing' : formatNaira(kobo)}</td>
);

type DetailsProps = {
  item: ReconcileItem;
  busy: boolean;
  onRecover: (reference: string) => void;
};

function Details({ item, busy, onRecover }: DetailsProps) {
  const shop = item.shop ?? 'An account number we do not know';
  if (item.result === 'missing_in_ours') {
    return (
      <>
        <p>
          <b>{shop}.</b> The provider has this money, but its webhook never reached us. Bringing it
          back asks the provider for the same event and handles it like any other, so it can only
          ever count once.
        </p>
        <button className="yellow" disabled={busy} onClick={() => onRecover(item.reference)}>
          Bring this payment back
        </button>
      </>
    );
  }
  return (
    <p>
      <b>{shop}.</b>{' '}
      {item.result === 'missing_at_provider'
        ? 'This is serious. We told a shop that money landed, but the provider has no record of it. Ask the provider first, and find out how it got into our books.'
        : 'We both have this payment, but not for the same amount. Ask the provider which one is right.'}{' '}
      A person must decide. Nothing on this page can change a balance.
    </p>
  );
}

function Ledger({ ledger }: { ledger: LedgerChecks }) {
  const checks = [
    {
      name: 'Total debits equal total credits',
      ok: ledger.debitsKobo === ledger.creditsKobo,
      detail: `${formatNaira(ledger.debitsKobo)} and ${formatNaira(ledger.creditsKobo)}`,
    },
    {
      name: 'Every saved balance equals the sum of its entries',
      ok: ledger.wrongBalances === 0,
      detail: ledger.wrongBalances === 0 ? 'All of them' : `${ledger.wrongBalances} do not`,
    },
    {
      name: 'Payouts in transit equal the withdrawals still on their way',
      ok: ledger.inTransitKobo === ledger.unfinishedKobo,
      detail: `${formatNaira(ledger.inTransitKobo)} and ${formatNaira(ledger.unfinishedKobo)}`,
    },
  ];
  return (
    <section>
      <h2>The ledger itself</h2>
      <ul className="card">
        {checks.map(({ name, ok, detail }) => (
          <li key={name}>
            <span>
              {name}
              <small className="muted">{detail}</small>
            </span>
            <b className={ok ? 'landed' : 'warn'}>{ok ? 'Pass' : 'Fail'}</b>
          </li>
        ))}
      </ul>
    </section>
  );
}
