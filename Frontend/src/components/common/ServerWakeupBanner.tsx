import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, AlertCircle } from 'lucide-react';
import {
  BackendConnectionState,
  retryBackendConnection,
  subscribeBackendConnection,
} from '../../lib/api';

export const ServerWakeupBanner: React.FC = () => {
  const [state, setState] = useState<BackendConnectionState>('connected');
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    return subscribeBackendConnection(setState);
  }, []);

  if (state === 'connected' || state === 'connecting' || state === 'waking') return null;

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryBackendConnection();
    } finally {
      setRetrying(false);
    }
  };

  if (state === 'interrupted') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-connection-state={state}
        className="w-full px-3 py-1.5 text-xs font-medium flex flex-wrap items-center justify-center gap-2 border-b bg-slate-100 text-slate-800 border-slate-300"
      >
        <WifiOff className="w-3.5 h-3.5 text-slate-600 shrink-0" />
        <span>Connection interrupted — check your internet connection. Unsaved form data is preserved.</span>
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

  if (state === 'unavailable') {
    return (
      <div
        role="status"
        aria-live="polite"
        data-connection-state={state}
        className="w-full px-3 py-1.5 text-xs font-medium flex flex-wrap items-center justify-center gap-2 border-b bg-amber-50 text-amber-950 border-amber-200"
      >
        <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0" />
        <span>Server unavailable right now. Unsaved form data is preserved.</span>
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

  return null;
};
