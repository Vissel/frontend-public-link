import React from "react";
import {
  AppBar,
  Box,
  Button,
  Container,
  Stack,
  Toolbar,
  Typography,
} from "@mui/material";
import { Link as RouterLink, useLocation } from "react-router-dom";
import { useAuth } from "./AuthContext";
import NotificationBell from "./components/NotificationBell";
import AccountMenu from "./components/AccountMenu";
import { ADMIN_ROLES, landingRouteFor } from "./util/roles";
import { useTranslation } from "react-i18next";

function Header() {
  const location = useLocation();
  const { auth, roles, userRole, hasAnyRole } = useAuth();
  const { t, i18n } = useTranslation();

  const isAuthenticated = Boolean(auth);
  // Checked against the whole role set: an account can be a seller AND an admin, and
  // which one happens to be primary says nothing about what it may do.
  const isAdmin = hasAnyRole(ADMIN_ROLES);
  // Anonymous visitors on a public sale space must come back to it after
  // signing up or signing in: the older /api/v1/publish/saleUrl link and the
  // /publink page, which is where yoga timetables and court grids are booked.
  const isPublicSpace =
    location.pathname === "/api/v1/publish/saleUrl" || location.pathname === "/publink";
  const returnTo = `${location.pathname}${location.search}`;
  const registerTarget = isPublicSpace ? `/register?next=${encodeURIComponent(returnTo)}` : "/register";
  const loginTarget = isPublicSpace ? `/login?next=${encodeURIComponent(returnTo)}` : "/login";
  // Admins and sellers keep their workspaces. Any other signed-in role (a
  // buyer, for instance) has no workspace to land in: the seller home would
  // bounce it straight back to the login form, so the plan screen - which
  // every non-admin account may open - is the honest destination.
  const homeTarget = landingRouteFor({ roles, userRole, isAuthenticated });

  const handleLanguageChange = (lang) => {
    i18n.changeLanguage(lang);
  };

  // The nav entries are data rather than a wall of JSX because on a phone they
  // move to their own swipeable row and disappear entirely when there is
  // nowhere to go (an empty row would still cost vertical space).
  const navItems = [];
  if (isAuthenticated && location.pathname !== homeTarget) {
    navItems.push({ to: homeTarget, label: t("header.workspace"), variant: "text" });
  }
  // Buying more capacity is open to every account that can own a plan, so it
  // sits next to the workspace rather than inside the setup page, which
  // sellers only reach as a read-only view.
  if (isAuthenticated && !isAdmin) {
    navItems.push({
      to: "/morePlan",
      label: t("header.morePlan"),
      variant: location.pathname === "/morePlan" ? "contained" : "text",
    });
    // The Manage hub: sale environments and yoga plans for a seller, booking
    // history and the plans the account holds for every non-admin role.
    navItems.push({
      to: "/manage",
      label: t("header.manage"),
      variant: location.pathname === "/manage" ? "contained" : "text",
    });
  }
  // Admins keep the setup screen. Sellers and buyers reach their own settings,
  // plans and transfer accounts from the identity block of the account menu
  // (/self), so there is no header entry for them.
  if (isAuthenticated && isAdmin) {
    navItems.push({ to: "/setup", label: t("header.setup"), variant: "text" });
    // Accounts and roles are administered from their own screen now, rather than
    // from a table at the bottom of the workspace.
    navItems.push({
      to: "/adminUsers",
      label: t("header.userManagement"),
      variant: location.pathname === "/adminUsers" ? "contained" : "text",
    });
  }
  // The community news feed is public: signed-in or not, everyone reads and
  // votes. Only posting needs an account (enforced at the gateway), and the
  // page says so in place instead of bouncing the visitor to the login form.
  navItems.push({
    to: "/news",
    label: t("header.news"),
    variant: location.pathname.startsWith("/news") ? "contained" : "text",
  });
  if (!isAuthenticated) {
    navItems.push({
      to: registerTarget,
      label: t("header.register"),
      variant: location.pathname === "/register" ? "contained" : "outlined",
    });
    navItems.push({
      to: loginTarget,
      label: t("header.login"),
      variant: location.pathname === "/login" ? "contained" : "text",
    });
  }

  return (
    <AppBar
      position="sticky"
      color="inherit"
      elevation={0}
      sx={{
        borderBottom: "1px solid",
        borderColor: "divider",
        backdropFilter: "blur(18px)",
        backgroundColor: "rgba(255, 255, 255, 0.9)",
      }}
    >
      <Container maxWidth="lg">
        <Toolbar
          disableGutters
          sx={{
            minHeight: { xs: 56, md: 80 },
            gap: { xs: 1, md: 2 },
            flexWrap: { xs: "wrap", md: "nowrap" },
          }}
        >
          <Stack
            component={RouterLink}
            to={homeTarget}
            direction="row"
            spacing={1.5}
            alignItems="center"
            sx={{
              flexGrow: 1,
              color: "inherit",
              textDecoration: "none",
              minWidth: 0,
              order: { xs: 1, md: 1 },
              flexShrink: 1,
            }}
          >
            <Box
              component="img"
              src="/img/logo-3.png"
              alt="Public link"
              sx={{
                width: { xs: 40, md: 56 },
                height: { xs: 40, md: 56 },
                borderRadius: 2,
                objectFit: "cover",
                boxShadow: "0 12px 24px rgba(15, 76, 129, 0.18)",
              }}
            />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700 }}>
                {t("header.publicLink")}
              </Typography>
              {/* The tagline is the first thing to go on a phone: it competes
                  with the buttons for the same 375px. */}
              <Typography
                variant="body2"
                color="text.secondary"
                noWrap
                sx={{ display: { xs: "none", sm: "block" } }}
              >
                {t("header.tagline")}
              </Typography>
            </Box>
          </Stack>

          {/* Identity cluster stays on the first row on every screen size -
              these are the controls a visitor reaches for mid-page. */}
          <Stack
            direction="row"
            spacing={0.5}
            alignItems="center"
            justifyContent="flex-end"
            sx={{ order: { xs: 2, md: 3 }, flexShrink: 0 }}
          >
            <Button
              variant={i18n.language === "en" ? "contained" : "outlined"}
              size="small"
              onClick={() => handleLanguageChange("en")}
              sx={{ minWidth: 40, p: 0.5 }}
            >
              EN
            </Button>
            <Button
              variant={i18n.language === "vi" ? "contained" : "outlined"}
              size="small"
              onClick={() => handleLanguageChange("vi")}
              sx={{ minWidth: 40, p: 0.5 }}
            >
              VI
            </Button>
            {/* Every signed-in role gets the bell: the endpoints are
                identity-scoped, not role-scoped, so a buyer now sees the
                "plan activated" news their purchase ends with, and the admin
                keeps the payment confirmations they act on. */}
            {isAuthenticated && <NotificationBell />}
            {isAuthenticated && <AccountMenu />}
          </Stack>

          {navItems.length > 0 && (
            <Stack
              component="nav"
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{
                order: { xs: 3, md: 2 },
                flexGrow: { md: 1 },
                // Own row on a phone, and swipeable rather than wrapping: a
                // three-line header would eat a third of a small screen.
                flexBasis: { xs: "100%", md: "auto" },
                justifyContent: { xs: "flex-start", md: "flex-end" },
                flexWrap: "nowrap",
                overflowX: { xs: "auto", md: "visible" },
                overscrollBehaviorX: "contain",
                WebkitOverflowScrolling: "touch",
                scrollbarWidth: "none",
                msOverflowStyle: "none",
                "&::-webkit-scrollbar": { display: "none" },
                pb: { xs: 0.5, md: 0 },
              }}
            >
              {navItems.map((item) => (
                <Button
                  key={item.to}
                  component={RouterLink}
                  to={item.to}
                  variant={item.variant}
                  sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
                >
                  {item.label}
                </Button>
              ))}
            </Stack>
          )}
        </Toolbar>
      </Container>
    </AppBar>
  );
}

export default Header;
