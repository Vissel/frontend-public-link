import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  CircularProgress,
  Link,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { pubApi } from "../api";
import PageContainer from "../components/PageContainer";
import SellerGenerateForm from "../form/SellerGenerateForm";
import SaleWindowEditDialog from "../form/SaleWindowEditDialog";
import SectionBlock from "../components/SectionBlock";
import CardWrapper from "../components/CardWrapper";
import ShareLinkQrButton from "../components/ShareLinkQrButton";
import ProductTitleEditor from "../components/ProductTitleEditor";
import BookingHistory from "../components/BookingHistory";
import { useTranslation } from "react-i18next";
import { getExportLocale } from "../i18n/exportLocale";
import { formatVND } from "../util/clipboard";
import { ROLE } from "../util/roles";

const DEFAULT_ROWS_PER_PAGE = 10;
const ROWS_PER_PAGE_OPTIONS = [5, 10, 25, 50];
const INACTIVE_LINK_ERROR_TIMEOUT_MS = 3000;

const Home = () => {
  const [username, setUsername] = useState("");
  const [sellerInfo, setSellerInfo] = useState(null);
  const [saleEnvs, setSaleEnvs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(DEFAULT_ROWS_PER_PAGE);
  const [total, setTotal] = useState(0);
  const [openGenerate, setOpenGenerate] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [inactiveLinkNotice, setInactiveLinkNotice] = useState("");
  const inactiveLinkTimerRef = useRef(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // Environment whose sale window the seller is editing; null keeps the dialog shut.
  const [windowEnv, setWindowEnv] = useState(null);
  // Payment plan verdict of the signed-in seller: a seller without a usable
  // plan has to buy one before a link can be generated.
  const [planGate, setPlanGate] = useState(null);
  const frontendOrigin = window.location.origin;
  const { t } = useTranslation();

  useEffect(() => () => {
    if (inactiveLinkTimerRef.current) clearTimeout(inactiveLinkTimerRef.current);
  }, []);

  const fallbackCopy = (text, onDone) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.opacity = 0;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand("copy");
      onDone();
    } catch (e) {
      console.error("Copy failed", e);
    } finally {
      document.body.removeChild(textArea);
    }
  };

  const showInactiveLinkError = () => {
    if (inactiveLinkTimerRef.current) {
      clearTimeout(inactiveLinkTimerRef.current);
    }
    setInactiveLinkNotice(t("home.errors.linkInactive"));
    inactiveLinkTimerRef.current = setTimeout(() => {
      setInactiveLinkNotice("");
      inactiveLinkTimerRef.current = null;
    }, INACTIVE_LINK_ERROR_TIMEOUT_MS);
  };

  const handleCopyLink = (key, value) => {
    const text = addHostToHref(value);
    if (!text) return;
    const markCopied = () => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(markCopied)
        .catch(() => fallbackCopy(text, markCopied));
    } else {
      fallbackCopy(text, markCopied);
    }
  };

  const addHostToHref = (link) => {
    if (!link) {
      return "";
    }

    return /^https?:\/\//i.test(link)
      ? link
      : `${frontendOrigin}${link}`;
  };

  const handleSaveProductTitle = async (productId, title) => {
    const response = await pubApi.post("/api/v1/seller/product/title", { productId, title });
    return response.data?.productName || title;
  };

  const applySavedProductTitle = (productId, productName) => {
    setSaleEnvs((current) => current.map((env) => (
      String(env.productId) === String(productId) ? { ...env, productName } : env
    )));
    setSuccessMessage(t("productTitle.saved"));
  };

  const handleExport = async (requestUUID) => {
    if (!requestUUID) return;
    try {
      const response = await pubApi.post(
        "/api/v1/seller/export",
        { requestUUID, locale: getExportLocale() },
        { responseType: "blob" }
      );
      const blob = new Blob(
        [response.data],
        { type: response.headers["content-type"] || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
      );
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `export-${requestUUID}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export failed", err);
    }
  };

  /**
   * Two-step streaming export pattern:
   * 1. POST /exportAllToken → send params, get download token
   * 2. GET /stream/exportAll/{token} → stream the Excel file
   * 
   * This avoids buffering the entire file in memory and supports
   * large exports that would otherwise timeout or consume too much RAM.
   */
  const handleExportAll = async () => {
    try {
      // Step 1: Get download token
      const tokenResponse = await pubApi.post("/api/v1/seller/getExportToken", {
        sellerName: username,
        locale: getExportLocale(),
      });
      const downloadToken = tokenResponse.data?.downloadToken;
      if (!downloadToken) {
        console.error("No download token received");
        return;
      }

      // Step 2: Download using pubApi.get() so the auth interceptor attaches the Bearer token
      const response = await pubApi.get(
        `/api/v1/seller/stream/exportAll/${downloadToken}`,
        { responseType: "blob" }
      );

      const blob = new Blob(
        [response.data],
        { type: response.headers["content-type"] || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }
      );
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      // Extract filename from Content-Disposition header if available
      const disposition = response.headers["content-disposition"];
      const filenameMatch = disposition && disposition.match(/filename="?([^";\n]+)"?/);
      a.download = filenameMatch ? filenameMatch[1] : `seller-report-${username}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export all failed", err);
    }
  };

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
          const [infoRes, listRes] = await Promise.all([
            pubApi.post("/api/v1/seller/getInfo", { username: sellerName }),
            pubApi.post("/api/v1/seller/listRequest", {
              page: page + 1,
              size: rowsPerPage,
              listData: [{ sellerName }],
            }),
          ]);

          if (infoRes.status === 200) {
            setSellerInfo(infoRes.data);
          }
          if (listRes.status === 200) {
            setSaleEnvs(listRes.data.listSaleEnv || []);
            setTotal(listRes.data.total || 0);
          }
        } else {
          // Buyer: only their own business profile, never a seller endpoint.
          const selfRes = await pubApi.get("/api/v1/account/self");
          if (selfRes.status === 200) {
            setSellerInfo(selfRes.data);
          }
          setSaleEnvs([]);
          setTotal(0);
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
  }, [state, auth.username, isSeller, page, rowsPerPage, refreshKey, t]);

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
            {/* {sellerInfo && (
              <Stack spacing={1}>

                <Stack direction="row" spacing={2} flexWrap="wrap">
                  {sellerInfo.email && (
                    <Typography variant="body2" color="text.secondary">
                      {t("home.email")} {sellerInfo.email}
                    </Typography>
                  )}
                  {sellerInfo.role && (
                    <Chip
                      label={sellerInfo.role}
                      size="small"
                      color="primary"
                      variant="outlined"
                      onClick={() => { }}
                      clickable={false}
                    />
                  )}
                </Stack>
              </Stack>
            )} */}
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

        {(saleEnvs.length > 0 || total > 0) && (
          <SectionBlock
            title={t("home.saleEnvironments")}
          // description={t("home.saleEnvironmentsDesc")}
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={{ xs: 1.5, sm: 2 }}
              alignItems={{ xs: "stretch", sm: "center" }}
              useFlexGap
              flexWrap="wrap"
              sx={{ mb: 2 }}
            >
              <TextField
                size="small"
                placeholder={t("home.searchByProduct")}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                sx={{ minWidth: { xs: 0, sm: 250 } }}
              />
              <Button
                variant="contained"
                onClick={handleExportAll}
                sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
              >
                {t("home.exportAll")}
              </Button>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ ml: { sm: "auto" }, whiteSpace: "nowrap" }}
              >
                {t("home.total")} {total} | {t("home.displaying")} {saleEnvs.filter((env) =>
                  !searchText ||
                  (env.productName || "").toLowerCase().includes(searchText.toLowerCase())
                ).length}
              </Typography>
            </Stack>
            {inactiveLinkNotice && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {inactiveLinkNotice}
              </Alert>
            )}
            <TableContainer sx={{ overflowX: "auto" }}>
              <Table size="small" sx={{ minWidth: 1200 }}>
                <TableHead>
                  <TableRow>
                    {/* <TableCell>{t("home.requestUuid")}</TableCell> */}
                    <TableCell>{t("home.productName")}</TableCell>
                    <TableCell>{t("home.link")}</TableCell>
                    <TableCell>{t("home.status")}</TableCell>
                    <TableCell>{t("home.createdAt")}</TableCell>
                    {/* <TableCell>{t("home.endedAt")}</TableCell> */}
                    <TableCell>{t("home.plannedStartedAt")}</TableCell>
                    <TableCell>{t("home.plannedEndedAt")}</TableCell>
                    <TableCell>{t("home.orderNumTotal")}</TableCell>
                    <TableCell>{t("home.actions")}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {saleEnvs
                    .filter((env) =>
                      !searchText ||
                      (env.productName || "").toLowerCase().includes(searchText.toLowerCase())
                    )
                    .map((env, idx) => {
                      const uuid = env.requestUUID || "";
                      return (
                        <TableRow
                          key={uuid || idx}
                          hover
                          onClick={() => {
                            if (!env.envStatus) {
                              showInactiveLinkError();
                              return;
                            }
                            if (env.publicLink) {
                              navigate(env.publicLink);
                            }
                          }}
                          sx={{ cursor: env.publicLink ? "pointer" : "default" }}
                        >
                          {/* <TableCell>
                            {/* A real button, not a bare <a>: an anchor without
                                href is unreachable by keyboard and its hit area
                                on a phone is only the four characters. */}
                          {/* {last4 ? (
                              <Button
                                size="small"
                                variant="outlined"
                                title={t("common.copyValue", { value: uuid })}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleCopyText(`uuid-${uuid}`, uuid);
                                }}
                                sx={{ minWidth: 60, fontSize: "0.7rem" }}
                              >
                                {copiedKey === `uuid-${uuid}`
                                  ? t("common.copied")
                                  : last4}
                              </Button>
                            ) : "\u2014"}
                          </TableCell>  */}
                          <TableCell>
                            <Link
                              href={env.envStatus ? addHostToHref(env.publicLink) : undefined}
                              rel="noopener noreferrer"
                              underline="hover"
                              title={env.envStatus
                                ? `Open ${addHostToHref(env.publicLink)}`
                                : t("home.errors.linkInactive")}
                              onClick={(e) => {
                                if (!env.envStatus) {
                                  e.preventDefault();
                                  return;
                                }
                                e.stopPropagation();
                              }}
                            >
                              <ProductTitleEditor
                                productId={env.productId}
                                productName={env.productName}
                                onSave={handleSaveProductTitle}
                                onSaved={(productName) => applySavedProductTitle(env.productId, productName)}
                                disabled={!env.envStatus}
                              />
                            </Link>
                          </TableCell>
                          <TableCell
                            sx={{
                              maxWidth: 200,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {env.publicLink ? (
                              <Stack
                                direction="row"
                                spacing={1}
                                alignItems="center"
                              >
                                <Button
                                  size="small"
                                  variant="outlined"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleCopyLink(
                                      `pub-${env.requestUUID || idx}`,
                                      env.publicLink
                                    );
                                  }}
                                  sx={{ minWidth: 60, fontSize: "0.7rem" }}
                                >
                                  {copiedKey ===
                                    `pub-${env.requestUUID || idx}`
                                    ? t("common.copied")
                                    : t("common.copy")}
                                </Button>
                                <ShareLinkQrButton url={addHostToHref(env.publicLink)} />
                              </Stack>
                            ) : (
                              "\u2014"
                            )}
                          </TableCell>
                          <TableCell>
                            <Chip
                              label={env.envStatus ? t("common.active") : t("common.inactive")}
                              size="small"
                              color={env.envStatus ? "success" : "default"}
                              onClick={() => { }}
                              clickable={false}
                            />
                          </TableCell>
                          <TableCell>{env.createdAt || "\u2014"}</TableCell>
                          {/* <TableCell>{env.endedAt || "\u2014"}</TableCell> */}
                          <TableCell>{env.plannedStartedAt || "\u2014"}</TableCell>
                          <TableCell>{env.plannedEndedAt || "\u2014"}</TableCell>
                          <TableCell>
                            {env.orderTotal != null || env.totalProductQuantity != null
                              ? `${env.orderTotal ?? 0}/${env.totalProductQuantity ?? 0}`
                              : "\u2014"}
                          </TableCell>
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Stack direction="row" spacing={1}>
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={!env.envStatus}
                                onClick={() => setWindowEnv(env)}
                                sx={{ minWidth: 60, fontSize: "0.7rem" }}
                              >
                                {t("common.edit")}
                              </Button>
                              <Button
                                size="small"
                                variant="outlined"
                                onClick={() => handleExport(env.requestUUID)}
                                sx={{ minWidth: 60, fontSize: "0.7rem" }}
                              >
                                {t("home.excel")}
                              </Button>
                            </Stack>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                </TableBody>
              </Table>
            </TableContainer>
            <TablePagination
              component="div"
              count={total}
              page={page}
              onPageChange={(_, nextPage) => setPage(nextPage)}
              rowsPerPage={rowsPerPage}
              onRowsPerPageChange={(event) => {
                setRowsPerPage(Number(event.target.value));
                setPage(0);
              }}
              rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
            />
          </SectionBlock>
        )}

        {isSeller && saleEnvs.length === 0 && total === 0 && (
          <CardWrapper>
            <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", py: 3 }}>
              {t("home.noEnvironments")}
            </Typography>
          </CardWrapper>
        )}

        {/* Booking history: the account's own purchases across every product,
            shown after the sale workspace (or on its own for a buyer). */}
        <BookingHistory />
      </Stack>
    </PageContainer>
  );
};

export default Home;
