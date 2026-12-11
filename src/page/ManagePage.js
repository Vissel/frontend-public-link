import { useState } from "react";
import { Box, Stack, Typography } from "@mui/material";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import CardWrapper from "../components/CardWrapper";
import SectionToggleHeader from "../components/SectionToggleHeader";
import SaleEnvironmentsTable from "../components/SaleEnvironmentsTable";
import YogaPlansManager from "../components/YogaPlansManager";
import BookingHistory from "../components/BookingHistory";
import PlanPackagesTable from "../components/PlanPackagesTable";
import SaleWindowEditDialog from "../form/SaleWindowEditDialog";
import { ROLE } from "../util/roles";

// A group header stays light for the light theme: a soft blue tint with blue
// text and a thin left accent, so it reads as a header without a solid block.
// Its member bars sit inside the same card under a divider, so the membership
// is visible even while everything is collapsed.
const GROUP_BAR_SX = {
  color: "primary.main",
  bgcolor: "rgba(15, 76, 129, 0.08)",
  borderLeft: "3px solid",
  borderColor: "primary.main",
  borderRadius: 2,
  px: 2,
  py: 1,
  "&:hover": { bgcolor: "rgba(15, 76, 129, 0.14)" },
};

// Member bars keep the quiet grey fill: anything grey belongs to the blue
// group above it, and each bar still toggles its own content.
const SECTION_BAR_SX = {
  bgcolor: "blueGrey.50",
  borderRadius: 3,
  px: 2,
  py: 1,
  "&:hover": { bgcolor: "blueGrey.100" },
};

/**
 * A group is one card. Collapsed, it shows only its blue header; opened, a
 * divider and the member bars appear inside the same card, so the area a
 * member belongs to is always obvious.
 */
const GroupCard = ({ title, open, onToggle, testId, children }) => (
  <CardWrapper data-testid={testId} sx={{ p: { xs: 1.5, sm: 2 } }}>
    <SectionToggleHeader title={title} open={open} onToggle={onToggle} sx={GROUP_BAR_SX} />
    {open && (
      <Stack
        spacing={2}
        sx={{ mt: 2, pt: 1.5, borderTop: "1px solid", borderColor: "divider" }}
      >
        {children}
      </Stack>
    )}
  </CardWrapper>
);

/**
 * A member section: a grey toggle bar with its content directly beneath it.
 * The body is mounted only once opened, so a collapsed member costs nothing.
 */
const SectionBar = ({ title, open, onToggle, testId, children }) => (
  <Box data-testid={testId}>
    <SectionToggleHeader
      title={title}
      open={open}
      onToggle={onToggle}
      sx={{ ...SECTION_BAR_SX, mb: open ? 1.5 : 0 }}
    />
    {open && children}
  </Box>
);

const SECTION_KEYS = ["saleEnvironments", "yogaPlans", "history", "bookingPlan"];

/** Which group a deep-linked section belongs to. */
const groupForSection = (section) => {
  if (section === "saleEnvironments" || section === "yogaPlans") return "sales";
  if (section === "history" || section === "bookingPlan") return "bookings";
  return null;
};

/**
 * The seller/buyer management hub, arranged in two collapsible groups:
 *
 * - "My link" holds the seller's sale environments and yoga payment plans;
 * - "My Booking" holds the account's booking history and the plans it holds.
 *
 * Both groups start collapsed. Opening a group reveals its member bars inside
 * the same card; each member keeps its own expand/collapse and fetches on
 * first open. Home's deep links (?expand=<section>) open the owning group AND
 * the section so the requested area lands filled.
 *
 * The page title follows the environment that was clicked: yoga and badminton
 * environments are named by their business ("Manage Yoga" / "Manage Badminton
 * court"), any other by its product name, and the header entry opens the
 * generic "Manage".
 */
const ManagePage = () => {
  const { t } = useTranslation();
  const auth = useAuth();
  const [searchParams] = useSearchParams();
  const isSeller = Boolean(auth.hasAnyRole && auth.hasAnyRole([ROLE.SELLER]));

  const expand = searchParams.get("expand") || "";
  const productType = searchParams.get("productType") || "";
  const productName = searchParams.get("productName") || "";

  const [openGroups, setOpenGroups] = useState(() => {
    const group = groupForSection(expand);
    return { sales: group === "sales", bookings: group === "bookings" };
  });
  const [openSections, setOpenSections] = useState(() => {
    const initial = {};
    if (SECTION_KEYS.includes(expand)) initial[expand] = true;
    return initial;
  });
  const [windowEnv, setWindowEnv] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const toggleGroup = (key) => {
    setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSection = (key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const title = productType === "YOGA_BOOKING"
    ? t("manage.titleYoga")
    : productType === "BADMINTON_COURT"
      ? t("manage.titleBadminton")
      : productName
        ? t("manage.titleProduct", { name: productName })
        : t("manage.title");

  return (
    <PageContainer maxWidth="lg">
      <Stack spacing={3}>
        <Box>
          <Typography variant="h3" gutterBottom>
            {title}
          </Typography>
          <Typography variant="body1" color="text.secondary">
            {t("manage.subtitle")}
          </Typography>
        </Box>

        {isSeller && (
          <GroupCard
            title={t("manage.linkGroupTitle")}
            open={Boolean(openGroups.sales)}
            onToggle={() => toggleGroup("sales")}
            testId="manage-group-sales"
          >
            <SectionBar
              title={t("home.saleEnvironments")}
              open={Boolean(openSections.saleEnvironments)}
              onToggle={() => toggleSection("saleEnvironments")}
              testId="manage-sale-environments"
            >
              <SaleEnvironmentsTable
                sellerName={auth.username}
                refreshToken={refreshKey}
                onEditEnv={setWindowEnv}
              />
            </SectionBar>

            <SectionBar
              title={t("manage.yogaPlansTitle")}
              open={Boolean(openSections.yogaPlans)}
              onToggle={() => toggleSection("yogaPlans")}
              testId="manage-yoga-plans"
            >
              <YogaPlansManager />
            </SectionBar>
          </GroupCard>
        )}

        <GroupCard
          title={t("manage.bookingGroupTitle")}
          open={Boolean(openGroups.bookings)}
          onToggle={() => toggleGroup("bookings")}
          testId="manage-group-bookings"
        >
          {/* History keeps its own card and toggle; only the deep link differs. */}
          <BookingHistory initialOpen={expand === "history"} />

          <SectionBar
            title={t("manage.bookingPlanTitle")}
            open={Boolean(openSections.bookingPlan)}
            onToggle={() => toggleSection("bookingPlan")}
            testId="manage-booking-plan"
          >
            <PlanPackagesTable asSeller={isSeller} />
          </SectionBar>
        </GroupCard>

        <SaleWindowEditDialog
          open={Boolean(windowEnv)}
          environment={windowEnv}
          onClose={() => setWindowEnv(null)}
          onSaved={() => setRefreshKey((prev) => prev + 1)}
        />
      </Stack>
    </PageContainer>
  );
};

export default ManagePage;
