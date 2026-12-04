'use client';

import { useSyncExternalStore } from 'react';

// Shown while the phone has no connection. Pages already loaded keep working; anything that needs the
// server (bag, checkout, search) says so in its own message too.
const subscribe = (notify: () => void) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};

export function OfflineBanner() {
  const offline = useSyncExternalStore(
    subscribe,
    () => !navigator.onLine,
    () => false,
  );
  if (!offline) return null;
  return (
    <div className="offline-banner" role="status">
      You’re offline. You can keep browsing what’s loaded; your bag and checkout need a connection.
    </div>
  );
}
