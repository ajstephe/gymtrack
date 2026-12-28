import { db } from '../data/db';
import { useSyncStore } from '../store/syncStore';

// Both values are public by design: the key only allows calling the upload function, which checks
// this device's own secret. See supabase/migrations for the rules on the other side.
const SYNC_URL = 'https://bpoonpnxprqgmchoxvbc.supabase.co/rest/v1/rpc/upload_gym_data';
const PUBLISHABLE_KEY = 'sb_publishable_B9ZeYoVqJiscx05o7NnP9Q_JH6S0KEp';
const TIMEOUT_MS = 20_000;

const REASONS: Record<string, string> = {
  pairing_closed: "Sync isn't open for a new device right now.",
  other_device: 'Another device is already syncing. Only one device can sync at a time.',
  too_large: 'There is too much data to sync in one go.',
};

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** The backup format, minus photos and profile — those never leave the device. */
async function buildSyncData() {
  const [routines, exercises, sessions, sets, bodyWeights] = await Promise.all([
    db.routines.toArray(),
    db.exercises.toArray(),
    db.sessions.toArray(),
    db.sets.toArray(),
    db.bodyWeights.toArray(),
  ]);
  return { version: 1, routines, exercises, sessions, sets, bodyWeights };
}

async function upload(): Promise<void> {
  const { deviceKey, lastHash, update } = useSyncStore.getState();
  if (!deviceKey) return;
  try {
    const data = await buildSyncData();
    const hash = toHex(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(data))))
    );
    if (hash === lastHash) {
      update({ error: null });
      return;
    }
    const res = await fetch(SYNC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: PUBLISHABLE_KEY },
      body: JSON.stringify({ p_key: deviceKey, p_data: { ...data, exportedAt: new Date().toISOString() } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const result: { ok: boolean; reason?: string; received_at?: string } = await res.json();
    if (result.ok) {
      update({ lastHash: hash, lastSyncedAt: result.received_at ?? new Date().toISOString(), error: null });
    } else {
      update({ error: REASONS[result.reason ?? ''] ?? 'The sync was refused.' });
    }
  } catch {
    update({ error: "Couldn't reach the sync service. It will try again by itself." });
  }
}

let running: Promise<void> | null = null;
let again = false;

/** Uploads if anything changed. Calls made during an upload share one follow-up run. */
export function syncNow(): Promise<void> {
  if (!useSyncStore.getState().enabled) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await upload();
    } while (again && useSyncStore.getState().enabled);
  })().finally(() => {
    running = null;
  });
  return running;
}

export function turnOnSync(): Promise<void> {
  const { deviceKey, update } = useSyncStore.getState();
  update({
    enabled: true,
    error: null,
    deviceKey: deviceKey ?? toHex(crypto.getRandomValues(new Uint8Array(32))),
  });
  return syncNow();
}

export function turnOffSync() {
  useSyncStore.getState().update({ enabled: false, error: null });
}

/** Syncs on launch, on return to the app and on reconnecting, which also covers failed uploads. */
export function startAutoSync(): () => void {
  const onVisible = () => {
    if (document.visibilityState === 'visible') void syncNow();
  };
  const onOnline = () => void syncNow();
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  void syncNow();
  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onOnline);
  };
}
