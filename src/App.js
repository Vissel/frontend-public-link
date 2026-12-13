import React, { useEffect } from "react";
import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from "react-router-dom";
import LoginPage from "./page/LoginPage";
import ChangePasswordPage from "./page/ChangePasswordPage";
import AdminHomePage from "./page/AdminHomePage";
import AdminUsersPage from "./page/AdminUsersPage";
import GenerationPage from "./page/GenerationPage";
import SaleEnvPage from "./page/SaleUrlPage";
import RegisterPage from "./page/RegisterPage";
import SelfRegisterPage from "./page/SelfRegisterPage";
import PlanSelectPage from "./page/PlanSelectPage";
import MorePlanPage from "./page/MorePlanPage";
import EnvironmentDetailPage from "./page/EnvironmentDetailPage";
import NotificationPage from "./page/NotificationPage";
import AdminChatPage from "./page/AdminChatPage";
import SetupPage from "./page/SetupPage";
import SelfAccountPage from "./page/SelfAccountPage";
import ManagePage from "./page/ManagePage";
import PaymentPage from "./page/PaymentPage";
import BuyerSetupPage from "./page/BuyerSetupPage";
import NewsPage from "./page/NewsPage";
import NewsPostPage from "./page/NewsPostPage";
import AdminNewsManagementPage from "./page/AdminNewsManagementPage";

import { AuthProvider, useAuth } from "./AuthContext";
import ProtectedRoute from "./ProtectedRoute";
import Home from "./page/Home";
import ErrorPage from "./page/ErrorPage";
import RedirectionPage from "./page/RedirectionPage";
import PublinkPage from "./page/PublinkPage";
import Layout from "./Layout";
import ChatNotifier from "./components/ChatNotifier";
import useVisualViewport from "./hooks/useVisualViewport";

/**
 * Account lifecycle boundary.
 *
 * The session is now shared across tabs, so switching accounts (or signing out) in
 * one tab changes the identity underneath every tab. Everything that caches
 * per-account state - the chat stream, unread counts, notifications, avatars, drafts,
 * the admin console selection - lives inside this subtree, keyed by the session
 * GENERATION. A new generation (login/switch/logout) remounts the whole subtree so no
 * outgoing-account state survives into the new one, which is what keeps the earlier
 * "chat used the wrong account" bug from coming back now that login is shared.
 *
 * A token refresh bumps only the revision, not the generation, so refreshing never
 * remounts this tree or discards in-progress drafts. Module-level caches that outlive
 * a remount (chatStream's singleton, the persisted unread total) are fenced by their
 * own generation checks in util/chatStream.js and util/chatUnread.js.
 */
function AccountBoundary({ children }) {
  const { generation } = useAuth();
  return <React.Fragment key={generation}>{children}</React.Fragment>;
}

/**
 * A client-side route change keeps the scroll offset of the screen the visitor
 * just left, which on a phone means arriving halfway down a new page. Nothing
 * in the router restores it, so every navigation starts at the top.
 */
function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

function App() {
  // Publishes the visible viewport (--vvh / --vkb / --vot) once for the whole
  // app, so the dialogs, the chat panel and the admin console can stay above
  // the on-screen keyboard - which neither 100vh nor 100dvh accounts for on
  // iOS Safari or Android Chrome.
  useVisualViewport();

  return (
    <Router>
      <ScrollToTop />
      <AuthProvider>
        <AccountBoundary>
          {/* Lives outside the route tree on purpose: the unread badge in the
              header and the notification sound have to survive every navigation,
              including away from the chat page - but NOT an account switch, which
              remounts this whole boundary. */}
          <ChatNotifier />
          <Routes>
            <Route
              path="/login"
              element={
                <Layout>
                  <LoginPage />
                </Layout>
              }
            />
            <Route
              path="/change-password"
              element={
                <Layout>
                  <ChangePasswordPage />
                </Layout>
              }
            />
            <Route
              path="/link"
              element={
                <Layout>
                  <RedirectionPage />
                </Layout>
              }
            />
            <Route
              path="/api/v1/publish/saleUrl"
              element={
                <Layout>
                  <SaleEnvPage />
                </Layout>
              }
            />
            <Route
              path="/api/v1/publish/register"
              element={
                <Layout>
                  <RegisterPage />
                </Layout>
              }
            />
            {/* Open self-registration: no admin invitation needed. */}
            <Route
              path="/register"
              element={
                <Layout>
                  <SelfRegisterPage />
                </Layout>
              }
            />

            <Route
              path="/publink"
              element={
                <Layout>
                  <PublinkPage />
                </Layout>
              }
            />
            {/* Short public link page. /s/<slug> is resolved by the gateway to
              a redirect here, and the page fetches the sale space by slug, so
              the minted token never appears in the address bar. */}
            <Route
              path="/p/:slug"
              element={
                <Layout>
                  <PublinkPage />
                </Layout>
              }
            />
            <Route
              path="/p"
              element={
                <Layout>
                  <PublinkPage />
                </Layout>
              }
            />
            <Route
              path="/error"
              element={
                <Layout>
                  <ErrorPage />
                </Layout>
              }
            />
            {/* Public payment page: opened from the URL the admin sends */}
            <Route
              path="/payment"
              element={
                <Layout>
                  <PaymentPage />
                </Layout>
              }
            />
            {/* Buyer / reset password setup page: opened from the emailed link */}
            <Route
              path="/buyer-setup"
              element={
                <Layout>
                  <BuyerSetupPage />
                </Layout>
              }
            />


            {/* Public community news feed and one post with its discussion.
              Reads, votes and share counts are permit-all at the gateway, so
              both routes stay outside every ProtectedRoute tree and a share
              link works for anonymous visitors - only posting and commenting
              need an account, and both pages say so in place. */}
            <Route
              path="/news"
              element={
                <Layout>
                  <NewsPage />
                </Layout>
              }
            />
            <Route
              path="/news/:postUuid"
              element={
                <Layout>
                  <NewsPostPage />
                </Layout>
              }
            />

            <Route element={<ProtectedRoute allowedRoles={["ADMIN", "BADMINTON_ADMIN"]} />}>
              <Route
                path="/admin/news"
                element={
                  <Layout>
                    <AdminNewsManagementPage />
                  </Layout>
                }
              />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={["ADMIN"]} />}>
              <Route
                path="/adminHome"
                element={
                  <Layout>
                    <AdminHomePage />
                  </Layout>
                }
              />
              <Route
                path="/generationPage"
                element={
                  <Layout>
                    <GenerationPage />
                  </Layout>
                }
              />
              <Route
                path="/environmentDetail"
                element={
                  <Layout>
                    <EnvironmentDetailPage />
                  </Layout>
                }
              />
              <Route
                path="/notification"
                element={
                  <Layout>
                    <NotificationPage />
                  </Layout>
                }
              />
              <Route
                path="/adminChat"
                element={
                  <Layout>
                    <AdminChatPage />
                  </Layout>
                }
              />
              <Route
                path="/setup"
                element={
                  <Layout>
                    <SetupPage />
                  </Layout>
                }
              />
              {/* Accounts and their roles. Separate from the workspace because an
                account now holds a SET of roles, and managing it is its own job
                with its own guards. */}
              <Route
                path="/adminUsers"
                element={
                  <Layout>
                    <AdminUsersPage />
                  </Layout>
                }
              />
            </Route>

            <Route element={<ProtectedRoute allowedRoles={["SELLER"]} />}>
              <Route
                path="/plans"
                element={
                  <Layout>
                    <PlanSelectPage />
                  </Layout>
                }
              />
            </Route>

            {/* Home: the shared workspace. A seller sees their product links and
                plan; a buyer sees their own profile and booking history. Both
                roles land here from login, so it is no longer a seller-only
                route. */}
            <Route element={<ProtectedRoute allowedRoles={["SELLER", "BUYER"]} />}>
              <Route
                path="/home"
                element={
                  <Layout>
                    <Home />
                  </Layout>
                }
              />
            </Route>
            {/* Legacy address kept alive for bookmarks and mails already sent. */}
            <Route path="/sellerHome" element={<Navigate to="/home" replace />} />

            {/* Buy more capacity on top of a plan that is already running. Open
              to every role that can own a plan - admins cannot, they have no
              plan account to buy with. */}
            <Route element={<ProtectedRoute allowedRoles={["SELLER", "BUYER"]} />}>
              <Route
                path="/morePlan"
                element={
                  <Layout>
                    <MorePlanPage />
                  </Layout>
                }
              />
              {/* The account's own page, opened from the identity block of the
                header account menu. It replaced the old /sellerSetup screen
                and serves buyers as well, so the seller-only sections below
                it are hidden by the page itself. */}
              <Route
                path="/self"
                element={
                  <Layout>
                    <SelfAccountPage />
                  </Layout>
                }
              />
              {/* Manage: the seller's sale environments and yoga plans, plus
                the account's own booking history and the plans it holds.
                Each section is collapsed until asked for; Home deep-links
                into one of them with ?expand=<section>. */}
              <Route
                path="/manage"
                element={
                  <Layout>
                    <ManagePage />
                  </Layout>
                }
              />
            </Route>

            <Route
              path="*"
              element={
                <Layout>
                  <LoginPage />
                </Layout>
              }
            />
          </Routes>
        </AccountBoundary>
      </AuthProvider>
    </Router>
  );
}

export default App;
