import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ErrorBoundary } from '../components/common/ErrorBoundary';

// Private tools keep their own URLs and share the site's top navigation.
export const FeaturePageLayout: React.FC = () => {
  const { isLoggedIn } = useAuth();
  const location = useLocation();
  if (!isLoggedIn) return <Navigate to="/login" replace state={{ from: location }} />;
  const isFullBleedLayout =
    location.pathname === '/app/diary' || location.pathname === '/app/diary/';
  if (isFullBleedLayout) {
    return (
      <div className="w-full min-w-0 flex-1 overflow-x-hidden bg-light-bg">
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </div>
    );
  }
  const isExpandedLayout =
    location.pathname.includes('/account-security') ||
    location.pathname.includes('/profile') ||
    location.pathname.includes('/vault') ||
    location.pathname.includes('/diary');
  return (
    <div
      className={`bg-[radial-gradient(circle_at_top_left,_rgba(226,250,241,.72),_transparent_38%),linear-gradient(180deg,_#fbfffd_0%,_#f5fbf8_100%)] w-full overflow-x-hidden ${
        isExpandedLayout
          ? 'min-h-[calc(100dvh-4rem)] lg:h-full flex-1 min-h-0 py-1.5 sm:py-2.5 px-1 sm:px-4 lg:overflow-hidden flex flex-col'
          : 'min-h-[calc(100dvh-5rem)] py-3.5 sm:py-7 lg:py-10'
      }`}
    >
      <div
        className={`w-full min-w-0 ${
          isExpandedLayout
            ? 'max-w-[1780px] 2xl:max-w-[1920px] px-0.5 sm:px-2 h-full flex-1 min-h-0 flex flex-col'
            : 'max-w-7xl 2xl:max-w-[1536px] px-3 sm:px-6 lg:px-8'
        } mx-auto`}
      >
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </div>
    </div>
  );
};
