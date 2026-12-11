import { useEffect, useState } from "react";
import {
  Alert,
  Button,
  CircularProgress,
  Stack,
  Typography,
} from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { pubApi } from "../api";
import PageContainer from "../components/PageContainer";
import SellerGenerateForm from "../form/SellerGenerateForm";
import SaleWindowEditDialog from "../form/SaleWindowEditDialog";
import SectionBlock from "../components/SectionBlock";
import SaleEnvironmentsTable from "../components/SaleEnvironmentsTable";
import BookingHistory from "../components/BookingHistory";
import { useTranslation } from "react-i18next";
import { formatVND } from "../util/clipboard";
import { ROLE } from "../util/roles";

const Home = () => {
  const [username, setUsername] = useState("");
  const [sellerInfo, setSellerInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openGenerate, setOpenGenerate] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  // Environment whose sale window the seller is editing; null keeps the dialog shut.
  const [windowEnv, setWindowEnv] = useState(null);
  // Payment plan verdict of the signed-in seller: a seller without a usable
  // plan has to buy one before a link can be generated.
  const [planGate, setPlanGate] = useState(null);
  const { t } = useTranslation();

  const navigate = useNavigate();
  const { state } = useLocation();
  const auth = useAuth();
  // Buyers share this page with sellers. Only a seller (or an account that
  // also holds the seller role) may call the seller endpoints or see the sale
  // workspace; a buyer gets their own profile plus booking history.
  const isSeller = Boolean(auth.hasAnyRole && auth.hasAnyRole([ROLE.SELLER]));

  /**
   * A conversion that owed nothing lands here: MorePlanPage has already applied
   * it and sent the account home, so the confirmation is carried by the
   * navigation rather than shown on the page being left behind.
   */
  const [convertedNote, setConvertedNote] = useState(state?.planConverted || null);
  useEffect(() => {
    if (state?.planConverted) {
      setConvertedNote(state.planConverted);
    }
  }, [state]);

  useEffect(() => {
    const sellerName = state?.username || auth.username || "";
    setUsername(sellerName);

    if (!sellerName) {
      setLoading(false);
      return;
    }

    const fetchData = async () => {
      try {
        if (isSeller) {
          const infoRes = await pubApi.post("/api/v1/seller/getInfo", { username: sellerName });
          if (infoRes.status === 200) {
            setSellerInfo(infoRes.data);
          }
        } else {
          // Buyer: only their own business profile, never a seller endpoint.
          const selfRes = await pubApi.get("/api/v1/account/self");
          if (selfRes.status === 200) {
            setSellerInfo(selfRes.data);
          }
        }
      } catch (err) {
        console.error("Home data fetch failed:", err);
        setError(
          err?.response?.data?.message ||
          t("home.errors.unableToLoad")
        );
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [state, auth.username, isSeller, t]);

  useEffect(() => {
    // Plan guidance is a seller concern; a buyer has no sale plan to check.
    if (!isSeller) return undefined;
    let cancelled = false;
    pubApi
      .post("/api/v1/sellerPlan/check")
      .then((res) => {
        if (!cancelled) {
          setPlanGate(res.data || null);
        }
      })
      .catch((err) => {
        // The banner is guidance, not a gate: when the check fails the seller
        // simply does not see it, and the generate flow still explains itself.
        console.error("Failed to check the payment plan", err);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey, isSeller]);

  if (loading) {
    return (
      <PageContainer maxWidth="md">
        <Stack
          direction="row"
          spacing={1.5}
          alignItems="center"
          justifyContent="center"
          sx={{ py: 8 }}
        >
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">
            {t("common.loading")}
          </Typography>
        </Stack>
      </PageContainer>
    );
  }

  if (error) {
    return (
      <PageContainer maxWidth="md">
        <SectionBlock title={t("home.title")} description={t("home.errors.loadFailed")}>
          <Alert severity="error">{error}</Alert>
        </SectionBlock>
      </PageContainer>
    );
  }

  const sellerDisplayName = sellerInfo?.fullName
    || sellerInfo?.name
    || sellerInfo?.username
    || username
    || "";
  const homeTitle = sellerDisplayName
    ? `${t(isSeller ? "home.title" : "home.buyerTitle")} - ${sellerDisplayName}`
    : t(isSeller ? "home.title" : "home.buyerTitle");

  return (
    <PageContainer maxWidth="xl">
      <Stack spacing={3}>
        {/* Quota exhaustion is reported inside the generate flow, right when
            the seller picks a plan with no links left and clicks Next. Keeping
            it out of the home banner avoids greeting every visit with a
            warning the seller only needs once they try to create a link. */}
        {planGate && !planGate.allowed && planGate.reason !== "QUOTA_EXHAUSTED" && (
          <Alert
            severity="info"
            sx={{ alignItems: "center" }}
            action={
              <Button color="inherit" size="small" onClick={() => navigate("/plans")}>
                {t("home.planBanner.action")}
              </Button>
            }
          >
            {t(`home.planBanner.${planGate.reason}`, {
              defaultValue: planGate.message || t("home.planBanner.fallback"),
            })}
          </Alert>
        )}
        <SectionBlock
          title={homeTitle}
          action={isSeller ? (
            <Button
              variant="contained"
              onClick={() => {
                setSuccessMessage("");
                setOpenGenerate(true);
              }}
            >
              {t("home.generateProductLink")}
            </Button>
          ) : undefined}
        >
          <Stack spacing={2}>
            {isSeller && (
              <Typography variant="body1" color="text.secondary">
                {t("home.usePublicLink")}
              </Typography>
            )}
            {successMessage && <Alert severity="success">{successMessage}</Alert>}
            {convertedNote && (
              <Alert
                severity="success"
                onClose={() => setConvertedNote(null)}
                sx={{ alignItems: "center" }}
              >
                <Stack spacing={0.5}>
                  <Typography variant="body2">
                    {t("home.planConverted", {
                      days: convertedNote.targetPlanDay,
                      links: convertedNote.targetEnvCount,
                    })}
                  </Typography>
                  {Number(convertedNote.feeDelta) < 0 && (
                    <Typography variant="caption" color="text.secondary">
                      {t("home.planConvertedLost", {
                        amount: formatVND(Math.abs(Number(convertedNote.feeDelta))),
                      })}
                    </Typography>
                  )}
                </Stack>
              </Alert>
            )}
          </Stack>
        </SectionBlock>

        <SellerGenerateForm
          open={openGenerate}
          onClose={() => setOpenGenerate(false)}
          onSuccess={async ({ message }) => {
            setOpenGenerate(false);
            setSuccessMessage(message || t("home.generateSuccess"));
            setRefreshKey((prev) => prev + 1);
          }}
        />

        <SaleWindowEditDialog
          open={Boolean(windowEnv)}
          environment={windowEnv}
          onClose={() => setWindowEnv(null)}
          onSaved={() => {
            setSuccessMessage(t("saleWindow.updated"));
            setRefreshKey((prev) => prev + 1);
          }}
        />

        {/* The table fetches and own its state; the Manage page renders the
            same component, so the two screens cannot drift apart. */}
        {isSeller && (
          <SectionBlock title={t("home.saleEnvironments")}>
            <SaleEnvironmentsTable
              sellerName={username}
              refreshToken={refreshKey}
              onEditEnv={setWindowEnv}
              onTitleSaved={() => setSuccessMessage(t("productTitle.saved"))}
              showManage
            />
          </SectionBlock>
        )}

        {/* Booking history: the account's own purchases across every product,
            shown after the sale workspace (or on its own for a buyer). Its
            Manage button opens the same section on the Manage page. */}
        <BookingHistory manageHref="/manage?expand=history" />
      </Stack>
    </PageContainer>
  );
};

export default Home;
