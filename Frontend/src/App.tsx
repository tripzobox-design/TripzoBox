import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';

// Context Providers
import { ToastProvider } from './context/ToastContext';
import { AuthProvider } from './context/AuthContext';
import { AdminAuthProvider } from './context/AdminAuthContext';
import { TripsProvider } from './context/TripsContext';
import { DiaryProvider } from './context/DiaryContext';
import { VaultProvider } from './context/VaultContext';
import { DestinationsProvider } from './context/DestinationsContext';
import { NotificationsProvider } from './context/NotificationsContext';

// Critical Shell & Landing Entry (kept eager for fast initial paint)
import { PublicShell } from './layouts/PublicShell';
import { HomeEntry } from './pages/HomeEntry';
import { ScrollToTop } from './components/common/ScrollToTop';

const lazyNamed = <T extends React.ComponentType<any>>(
  loader: () => Promise<Record<string, any>>,
  exportName: string
) =>
  lazy(async () => {
    const mod = await loader();
    return { default: mod[exportName] as T };
  });

// Secondary Layouts (Lazy)
const FeaturePageLayout = lazyNamed(() => import('./layouts/FeaturePageLayout'), 'FeaturePageLayout');
const AdminLayout = lazyNamed(() => import('./layouts/AdminLayout'), 'AdminLayout');

// Public & User Pages (Lazy Code-Split)
const AuthPage = lazyNamed(() => import('./pages/AuthPage'), 'AuthPage');
const ForgotPasswordPage = lazyNamed(() => import('./pages/ForgotPasswordPage'), 'ForgotPasswordPage');
const ExplorePage = lazyNamed(() => import('./pages/ExplorePage'), 'ExplorePage');
const HowItWorksPage = lazyNamed(() => import('./pages/HowItWorksPage'), 'HowItWorksPage');
const SafetyPage = lazyNamed(() => import('./pages/SafetyPage'), 'SafetyPage');
const AboutPage = lazyNamed(() => import('./pages/AboutPage'), 'AboutPage');
const CommunityRulesPage = lazyNamed(() => import('./pages/CommunityRulesPage'), 'CommunityRulesPage');
const VaultSecurityPage = lazyNamed(() => import('./pages/VaultSecurityPage'), 'VaultSecurityPage');
const ContactPage = lazyNamed(() => import('./pages/ContactPage'), 'ContactPage');
const TermsPage = lazyNamed(() => import('./pages/TermsPage'), 'TermsPage');
const PrivacyPage = lazyNamed(() => import('./pages/PrivacyPage'), 'PrivacyPage');

const TravelVaultPage = lazyNamed(() => import('./pages/TravelVaultPage'), 'TravelVaultPage');
const FindTripPage = lazyNamed(() => import('./pages/FindTripPage'), 'FindTripPage');
const CreateTripPage = lazyNamed(() => import('./pages/CreateTripPage'), 'CreateTripPage');
const TripDetailsPage = lazyNamed(() => import('./pages/TripDetailsPage'), 'TripDetailsPage');
const TripLeaderConsolePage = lazyNamed(() => import('./pages/TripLeaderConsolePage'), 'TripLeaderConsolePage');
const TravelDiaryPage = lazyNamed(() => import('./pages/TravelDiaryPage'), 'TravelDiaryPage');
const AddExperiencePage = lazyNamed(() => import('./pages/AddExperiencePage'), 'AddExperiencePage');
const CreateStoryPage = lazyNamed(() => import('./pages/CreateStoryPage'), 'CreateStoryPage');
const OnboardingPage = lazyNamed(() => import('./pages/OnboardingPage'), 'OnboardingPage');
const MessagesPage = lazyNamed(() => import('./pages/MessagesPage'), 'MessagesPage');
const NotificationsPage = lazyNamed(() => import('./pages/NotificationsPage'), 'NotificationsPage');
const StoryDetailPage = lazyNamed(() => import('./pages/StoryDetailPage'), 'StoryDetailPage');
const DestinationDetailPage = lazyNamed(() => import('./pages/DestinationDetailPage'), 'DestinationDetailPage');
const CreateDestinationPage = lazyNamed(() => import('./pages/CreateDestinationPage'), 'CreateDestinationPage');
const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
const AccountSecurityPage = lazyNamed(() => import('./pages/AccountSecurityPage'), 'AccountSecurityPage');
const UserProfilePage = lazyNamed(() => import('./pages/UserProfilePage'), 'UserProfilePage');
const NotFoundPage = lazyNamed(() => import('./pages/NotFoundPage'), 'NotFoundPage');

// Admin Pages (Lazy Code-Split — never downloaded by regular visitors)
const AdminLoginPage = lazyNamed(() => import('./pages/admin/AdminLoginPage'), 'AdminLoginPage');
const AdminDashboardPage = lazyNamed(() => import('./pages/admin/AdminDashboardPage'), 'AdminDashboardPage');
const AdminUsersPage = lazyNamed(() => import('./pages/admin/AdminUsersPage'), 'AdminUsersPage');
const AdminUserDetailsPage = lazyNamed(() => import('./pages/admin/AdminUserDetailsPage'), 'AdminUserDetailsPage');
const AdminTripsPage = lazyNamed(() => import('./pages/admin/AdminTripsPage'), 'AdminTripsPage');
const AdminTripDetailsPage = lazyNamed(() => import('./pages/admin/AdminTripDetailsPage'), 'AdminTripDetailsPage');
const AdminJoinRequestsPage = lazyNamed(() => import('./pages/admin/AdminJoinRequestsPage'), 'AdminJoinRequestsPage');
const AdminTrustSafetyPage = lazyNamed(() => import('./pages/admin/AdminTrustSafetyPage'), 'AdminTrustSafetyPage');
const AdminReviewsPage = lazyNamed(() => import('./pages/admin/AdminReviewsPage'), 'AdminReviewsPage');
const AdminReportsPage = lazyNamed(() => import('./pages/admin/AdminReportsPage'), 'AdminReportsPage');
const AdminBlocksPage = lazyNamed(() => import('./pages/admin/AdminBlocksPage'), 'AdminBlocksPage');
const AdminDiaryPage = lazyNamed(() => import('./pages/admin/AdminDiaryPage'), 'AdminDiaryPage');
const AdminCmsHomepagePage = lazyNamed(() => import('./pages/admin/AdminCmsHomepagePage'), 'AdminCmsHomepagePage');
const AdminDestinationsPage = lazyNamed(() => import('./pages/admin/AdminDestinationsPage'), 'AdminDestinationsPage');
const AdminCmsPagesPage = lazyNamed(() => import('./pages/admin/AdminCmsPagesPage'), 'AdminCmsPagesPage');
const AdminMediaPage = lazyNamed(() => import('./pages/admin/AdminMediaPage'), 'AdminMediaPage');
const AdminPackagesPage = lazyNamed(() => import('./pages/admin/AdminPackagesPage'), 'AdminPackagesPage');
const AdminNotificationsPage = lazyNamed(() => import('./pages/admin/AdminNotificationsPage'), 'AdminNotificationsPage');
const AdminServicesPage = lazyNamed(() => import('./pages/admin/AdminServicesPage'), 'AdminServicesPage');
const AdminAuthSettingsPage = lazyNamed(() => import('./pages/admin/AdminAuthSettingsPage'), 'AdminAuthSettingsPage');
const AdminSettingsPage = lazyNamed(() => import('./pages/admin/AdminSettingsPage'), 'AdminSettingsPage');
const AdminStaffPage = lazyNamed(() => import('./pages/admin/AdminStaffPage'), 'AdminStaffPage');
const AdminRolesPage = lazyNamed(() => import('./pages/admin/AdminRolesPage'), 'AdminRolesPage');
const AdminAuditLogsPage = lazyNamed(() => import('./pages/admin/AdminAuditLogsPage'), 'AdminAuditLogsPage');
const AdminSystemHealthPage = lazyNamed(() => import('./pages/admin/AdminSystemHealthPage'), 'AdminSystemHealthPage');

const RouteSkeletonFallback: React.FC = () => (
  <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 min-h-[75vh] animate-pulse space-y-4">
    <div className="h-8 w-48 rounded-xl bg-emerald-100/70" />
    <div className="h-44 w-full rounded-2xl bg-emerald-50 border border-emerald-100" />
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      <div className="h-36 rounded-2xl bg-white border border-gray-100" />
      <div className="h-36 rounded-2xl bg-white border border-gray-100 hidden sm:block" />
      <div className="h-36 rounded-2xl bg-white border border-gray-100 hidden sm:block" />
    </div>
  </div>
);

export const App: React.FC = () => {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ScrollToTop />
      <ToastProvider>
        <AuthProvider>
          <AdminAuthProvider>
            <TripsProvider>
              <DiaryProvider>
                <VaultProvider>
                  <DestinationsProvider>
                    <NotificationsProvider>
                      <AppRoutes />
                    </NotificationsProvider>
                  </DestinationsProvider>
                </VaultProvider>
              </DiaryProvider>
            </TripsProvider>
          </AdminAuthProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
};

export default App;

export const AppRoutes: React.FC = () => (
  <Suspense fallback={<RouteSkeletonFallback />}>
    <Routes>
      {/* =========================================
          ADMIN CONTROL PANEL ROUTES
         ========================================= */}
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin" element={<AdminLayout />}>
        <Route index element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="dashboard" element={<AdminDashboardPage />} />
        <Route path="users" element={<AdminUsersPage />} />
        <Route path="users/:userId" element={<AdminUserDetailsPage />} />
        <Route path="trips" element={<AdminTripsPage />} />
        <Route path="trips/:tripId" element={<AdminTripDetailsPage />} />
        <Route path="join-requests" element={<AdminJoinRequestsPage />} />
        <Route path="trust-safety" element={<AdminTrustSafetyPage />} />
        <Route path="reviews" element={<AdminReviewsPage />} />
        <Route path="reports" element={<AdminReportsPage />} />
        <Route path="blocks" element={<AdminBlocksPage />} />
        <Route path="diary" element={<AdminDiaryPage />} />
        <Route path="cms/homepage" element={<AdminCmsHomepagePage />} />
        <Route path="cms/destinations" element={<AdminDestinationsPage />} />
        <Route path="cms/pages" element={<AdminCmsPagesPage />} />
        <Route path="media" element={<AdminMediaPage />} />
        <Route path="packages" element={<AdminPackagesPage />} />
        <Route path="notifications" element={<AdminNotificationsPage />} />
        <Route path="system/services" element={<AdminServicesPage />} />
        <Route path="settings/auth" element={<AdminAuthSettingsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
        <Route path="administrators" element={<AdminStaffPage />} />
        <Route path="roles" element={<AdminRolesPage />} />
        <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        <Route path="system/health" element={<AdminSystemHealthPage />} />
      </Route>

      {/* =========================================
          PUBLIC MARKETING ROUTES (PublicShell)
         ========================================= */}
      <Route element={<PublicShell />}>
        <Route path="/" element={<HomeEntry />} />
        <Route path="/app" element={<FeaturePageLayout />}>
          <Route index element={<Navigate to="/" replace />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="vault" element={<TravelVaultPage />} />
          <Route path="trips" element={<FindTripPage />} />
          <Route path="trips/my" element={<FindTripPage />} />
          <Route path="trips/create" element={<CreateTripPage />} />
          <Route path="trips/:tripId" element={<TripDetailsPage />} />
          <Route path="trips/:tripId/console" element={<TripLeaderConsolePage />} />
          <Route path="trips/:tripId/requests" element={<TripLeaderConsolePage />} />
          <Route path="diary" element={<TravelDiaryPage />} />
          <Route path="diary/add" element={<AddExperiencePage />} />
          <Route path="diary/create-story" element={<CreateStoryPage />} />
          <Route path="stories/create" element={<CreateStoryPage />} />
          <Route path="profile" element={<AccountSecurityPage initialTab="profile" />} />
          <Route path="profile/settings" element={<AccountSecurityPage initialTab="security" />} />
          <Route path="account-security" element={<AccountSecurityPage initialTab="security" />} />
          <Route path="users/:userId" element={<UserProfilePage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="explore" element={<ExplorePage />} />
          <Route path="explore/create" element={<CreateDestinationPage />} />
          <Route path="explore/:destinationSlug" element={<DestinationDetailPage />} />
        </Route>
        <Route path="/dashboard" element={<Navigate to="/app/dashboard" replace />} />
        <Route path="/vault" element={<Navigate to="/app/vault" replace />} />
        <Route path="/diary" element={<Navigate to="/app/diary" replace />} />
        <Route path="/explore" element={<ExplorePage />} />
        <Route path="/explore/create" element={<CreateDestinationPage />} />
        <Route path="/explore/:destinationSlug" element={<DestinationDetailPage />} />
        <Route path="/stories" element={<Navigate to="/app/diary?tab=travel-stories" replace />} />
        <Route path="/stories/create" element={<CreateStoryPage />} />
        <Route path="/stories/:storySlug" element={<StoryDetailPage />} />
        <Route path="/users/:userId" element={<UserProfilePage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/safety" element={<SafetyPage />} />
        <Route path="/community-rules" element={<CommunityRulesPage />} />
        <Route path="/vault-security" element={<VaultSecurityPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/trips" element={<FindTripPage />} />
        <Route path="/trips/create" element={<CreateTripPage />} />
        <Route path="/trips/:tripId" element={<TripDetailsPage />} />
        {/* 404 Catch-All Page */}
        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* AUTH SPLIT ROUTES (Dedicated full-screen Auth layout) */}
      <Route path="/signup" element={<AuthPage initialMode="signup" />} />
      <Route path="/login" element={<AuthPage initialMode="login" />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
    </Routes>
  </Suspense>
);
