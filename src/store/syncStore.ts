import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SyncState {
  enabled: boolean;
  /** Random secret made on this device. The database accepts uploads from this key only. */
  deviceKey: string | null;
  lastSyncedAt: string | null;
  /** Fingerprint of the last data uploaded, so an unchanged tracker isn't sent again. */
  lastHash: string | null;
  error: string | null;
  update: (patch: Partial<Omit<SyncState, 'update'>>) => void;
}

export const useSyncStore = create<SyncState>()(
  persist(
    (set) => ({
      enabled: false,
      deviceKey: null,
      lastSyncedAt: null,
      lastHash: null,
      error: null,
      update: (patch) => set(patch),
    }),
    { name: 'gym-tracker-sync' }
  )
);
