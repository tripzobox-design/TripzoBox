const prefetched = new Set<string>();

const ROUTE_PREFETCHERS: Array<{ match: (path: string) => boolean; key: string; load: () => Promise<any> }> = [
  { key: 'explore', match: (p) => p === '/explore' || p.startsWith('/app/explore'), load: () => import('../pages/ExplorePage') },
  { key: 'trips', match: (p) => p === '/trips' || p.startsWith('/app/trips'), load: () => import('../pages/FindTripPage') },
  { key: 'diary', match: (p) => p === '/stories' || p.startsWith('/app/diary'), load: () => import('../pages/TravelDiaryPage') },
  { key: 'vault', match: (p) => p.startsWith('/app/vault'), load: () => import('../pages/TravelVaultPage') },
  { key: 'dashboard', match: (p) => p.startsWith('/app/dashboard'), load: () => import('../pages/DashboardPage') },
  { key: 'messages', match: (p) => p.startsWith('/app/messages'), load: () => import('../pages/MessagesPage') },
  { key: 'notifications', match: (p) => p.startsWith('/app/notifications'), load: () => import('../pages/NotificationsPage') },
  { key: 'profile', match: (p) => p.startsWith('/app/profile') || p.startsWith('/app/account-security'), load: () => import('../pages/AccountSecurityPage') },
  { key: 'auth', match: (p) => p === '/login' || p === '/signup', load: () => import('../pages/AuthPage') },
  { key: 'how-it-works', match: (p) => p === '/how-it-works', load: () => import('../pages/HowItWorksPage') },
  { key: 'safety', match: (p) => p === '/safety', load: () => import('../pages/SafetyPage') },
];

export const prefetchRoute = (path?: string | null): void => {
  if (!path || typeof window === 'undefined') return;
  const cleanPath = path.split('?')[0];
  for (const entry of ROUTE_PREFETCHERS) {
    if (entry.match(cleanPath)) {
      if (!prefetched.has(entry.key)) {
        prefetched.add(entry.key);
        void entry.load().catch(() => {
          prefetched.delete(entry.key);
        });
      }
      break;
    }
  }
};
