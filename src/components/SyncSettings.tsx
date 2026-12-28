import { useState } from 'react';
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react';
import { useSyncStore } from '../store/syncStore';
import { syncNow, turnOffSync, turnOnSync } from '../lib/sync';

export function SyncSettings() {
  const { enabled, lastSyncedAt, error } = useSyncStore();
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const status = !enabled
    ? 'Sync is off.'
    : busy
      ? 'Syncing…'
      : (error ??
        (lastSyncedAt
          ? `Last change synced ${new Date(lastSyncedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}.`
          : 'Waiting for the first sync.'));

  return (
    <div className="mb-4 rounded-2xl border-2 border-[var(--color-border)] bg-[var(--color-surface)] p-4">
      <h2 className="mb-1 text-sm font-semibold text-[var(--color-text-dim)]">Dashboard sync</h2>
      <p className="mb-3 text-xs text-[var(--color-text-faint)]">
        Copies your workouts, notes and body weight to your private database for the fitness dashboard. Photos and your
        age stay on this device.
      </p>
      <div className="mb-3 flex items-center gap-2.5" role="status">
        {!enabled ? (
          <CloudOff size={18} className="shrink-0 text-[var(--color-text-faint)]" />
        ) : error ? (
          <CloudAlert size={18} className="shrink-0 text-[var(--color-amber)]" />
        ) : (
          <Cloud size={18} className="shrink-0 text-[var(--color-lime)]" />
        )}
        <p className="text-sm text-[var(--color-text-dim)]">{status}</p>
      </div>
      {enabled ? (
        <div className="flex gap-2">
          <button
            onClick={() => run(syncNow)}
            disabled={busy}
            className="btn-glow-primary flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2.5 text-sm disabled:opacity-40 disabled:shadow-none"
          >
            <RefreshCw size={15} /> Sync now
          </button>
          <button
            onClick={turnOffSync}
            className="flex-1 rounded-lg border-2 border-[var(--color-border)] bg-[var(--color-surface-2)] py-2.5 text-sm font-semibold"
          >
            Turn off
          </button>
        </div>
      ) : (
        <button onClick={() => run(turnOnSync)} disabled={busy} className="btn-glow-primary w-full rounded-lg py-2.5 text-sm">
          Turn on sync
        </button>
      )}
    </div>
  );
}
