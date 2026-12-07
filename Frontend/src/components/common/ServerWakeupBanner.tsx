import React, { useEffect, useState } from 'react';
import { Loader2, RefreshCw, WifiOff, AlertCircle } from 'lucide-react';
import {
  BackendConnectionState,
  retryBackendConnection,
  subscribeBackendConnection,
} from '../../lib/api';

export const ServerWakeupBanner: React.FC = () => {
  const [state, setState] = useState<BackendConnectionState>('idle');
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    return subscribeBackendConnection(setState);
  }, []);

  if (state === 'idle') return null;

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryBackendConnection();
    } finally {
      setRetrying(false);
    }
  };

  if (state === 'device-offline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full px-3 py-1.5 text-xs font-medium flex flex-wrap items-center justify-center gap-2 border-b bg-slate-100 text-slate-800 border-slate-300"
      >
        <WifiOff className="w-3.5 h-3.5 text-slate-600 shrink-0" />
        <span>You are offline. Live server updates are paused and unsaved edits remain preserved locally.</span>
        <button
          type="button"
          onClick={() => void handleRetry()}
          disabled={retrying}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-300 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? 'Checking...' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  if (state === 'offline') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full px-3 py-1.5 text-xs font-medium flex flex-wrap items-center justify-center gap-2 border-b bg-amber-50 text-amber-950 border-amber-200"
      >
        <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
        <span>Unable to reach trip server after retries. Unsaved form data is preserved.</span>
        <button
          type="button"
          onClick={() => void handleRetry()}
          disabled={retrying}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-amber-300 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
          <span>{retrying ? 'Retrying...' : 'Retry'}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full px-3 py-1.5 text-xs font-medium flex items-center justify-center gap-2 border-b bg-emerald-50 text-emerald-900 border-emerald-200"
    >
      <Loader2 className="w-3.5 h-3.5 text-emerald-700 animate-spin shrink-0" />
      <span>Connecting to trip server — waking up cloud instance (free tier can take 20–45s)...</span>
    </div>
  );
};
