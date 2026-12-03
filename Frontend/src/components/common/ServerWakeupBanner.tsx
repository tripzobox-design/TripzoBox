import React, { useEffect, useState } from 'react';
import { Loader2, WifiOff } from 'lucide-react';
import { BackendConnectionState, subscribeBackendConnection } from '../../lib/api';

export const ServerWakeupBanner: React.FC = () => {
  const [state, setState] = useState<BackendConnectionState>('idle');

  useEffect(() => {
    return subscribeBackendConnection(setState);
  }, []);

  if (state === 'idle') return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`w-full px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-2 border-b transition-colors ${
        state === 'offline'
          ? 'bg-amber-50 text-amber-900 border-amber-200'
          : 'bg-emerald-50 text-emerald-900 border-emerald-200'
      }`}
    >
      {state === 'offline' ? (
        <>
          <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
          <span>Connection interrupted or waking up. Showing cached content until server responds.</span>
        </>
      ) : (
        <>
          <Loader2 className="w-3.5 h-3.5 text-emerald-700 animate-spin shrink-0" />
          <span>Connecting to trip server — waking up cloud instance...</span>
        </>
      )}
    </div>
  );
};
