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
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api";
import ProductTitleEditor from "./ProductTitleEditor";
import ShareLinkQrButton from "./ShareLinkQrButton";
import { getExportLocale } from "../i18n/exportLocale";
import { salePagePath } from "../util/publicLink";

const DEFAULT_ROWS_PER_PAGE = 10;
const ROWS_PER_PAGE_OPTIONS = [5, 10, 25, 50];
const INACTIVE_LINK_ERROR_TIMEOUT_MS = 3000;

/**
 * The seller's sale environments table: search, per-row links and QR codes,
 * order counts, Excel export and pagination.
 *
 * Owns its own fetch (POST /api/v1/seller/listRequest) so both the Home
 * workspace and the Manage page render the exact same table without either
 * duplicating the markup. The parent supplies the identity, a refresh token
 * that forces a refetch (a new link was minted, a window changed) and the
 * handlers for things that open dialogs owned by the page.
 *
 * `showManage` adds the row-level "Manage" button that deep-links into
 * /manage with the section to open and the title context.
 */
const SaleEnvironmentsTable = ({
  sellerName,
  refreshToken = 0,
  onEditEnv,
  onTitleSaved,
  showManage = false,
}) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [envs, setEnvs] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [searchText, setSearchText] = useState("");
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(DEFAULT_ROWS_PER_PAGE);
  const [inactiveLinkNotice, setInactiveLinkNotice] = useState("");
  const inactiveLinkTimerRef = useRef(null);
  const frontendOrigin = window.location.origin;

  useEffect(() => () => {
    if (inactiveLinkTimerRef.current) clearTimeout(inactiveLinkTimerRef.current);
  }, []);

  useEffect(() => {
    if (!sellerName) return undefined;
    let cancelled = false;
    setLoading(true);
    setError("");
    pubApi
      .post("/api/v1/seller/listRequest", {
        page: page + 1,
        size: rowsPerPage,
        listData: [{ sellerName }],
      })
      .then((res) => {
        if (cancelled) return;
        setEnvs(res.data?.listSaleEnv || []);
        setTotal(res.data?.total || 0);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Sale environments fetch failed:", err);
        setError(err?.response?.data?.message || t("home.errors.unableToLoad"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sellerName, page, rowsPerPage, refreshToken, t]);

  const addHostToHref = (link) => {
    if (!link) {
      return "";
    }
    return /^https?:\/\//i.test(link) ? link : `${frontendOrigin}${link}`;
  };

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

  const markCopied = (key) => {
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2000);
  };

  const handleCopyLink = (key, value) => {
    const text = addHostToHref(value);
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => markCopied(key))
        .catch(() => fallbackCopy(text, () => markCopied(key)));
    } else {
      fallbackCopy(text, () => markCopied(key));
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

  const handleSaveProductTitle = async (productId, title) => {
    const response = await pubApi.post("/api/v1/seller/product/title", { productId, title });
    return response.data?.productName || title;
  };

  const applySavedProductTitle = (productId, productName) => {
    setEnvs((current) => current.map((env) => (
      String(env.productId) === String(productId) ? { ...env, productName } : env
    )));
    if (onTitleSaved) onTitleSaved(productName);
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
   * 1. POST /exportAllToken -> send params, get download token
   * 2. GET /stream/exportAll/{token} -> stream the Excel file
   *
   * This avoids buffering the entire file in memory and supports
   * large exports that would otherwise timeout or consume too much RAM.
   */
  const handleExportAll = async () => {
    try {
      const tokenResponse = await pubApi.post("/api/v1/seller/getExportToken", {
        sellerName,
        locale: getExportLocale(),
      });
      const downloadToken = tokenResponse.data?.downloadToken;
      if (!downloadToken) {
        console.error("No download token received");
        return;
      }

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
      const disposition = response.headers["content-disposition"];
      const filenameMatch = disposition && disposition.match(/filename="?([^";\n]+)"?/);
      a.download = filenameMatch ? filenameMatch[1] : `seller-report-${sellerName}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Export all failed", err);
    }
  };

  const openManage = (env) => {
    const params = new URLSearchParams();
    if (env.requestUUID) params.set("requestUuid", env.requestUUID);
    if (env.productName) params.set("productName", env.productName);
    if (env.productType) params.set("productType", env.productType);
    params.set("expand", "saleEnvironments");
    navigate(`/manage?${params.toString()}`);
  };

  const filtered = envs.filter((env) => (
    !searchText || (env.productName || "").toLowerCase().includes(searchText.toLowerCase())
  ));

  if (loading && envs.length === 0) {
    return (
      <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" sx={{ py: 4 }}>
        <CircularProgress size={20} />
        <Typography variant="body2" color="text.secondary">
          {t("common.loading")}
        </Typography>
      </Stack>
    );
  }

  if (error) {
    return <Alert severity="error" onClose={() => setError("")}>{error}</Alert>;
  }

  return (
    <Stack spacing={2}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        spacing={{ xs: 1.5, sm: 2 }}
        alignItems={{ xs: "stretch", sm: "center" }}
        useFlexGap
        flexWrap="wrap"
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
          {t("home.total")} {total} | {t("home.displaying")} {filtered.length}
        </Typography>
      </Stack>
      {inactiveLinkNotice && (
        <Alert severity="error">{inactiveLinkNotice}</Alert>
      )}
      {envs.length === 0 && total === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ textAlign: "center", py: 3 }}>
          {t("home.noEnvironments")}
        </Typography>
      ) : (
        <>
          <TableContainer sx={{ overflowX: "auto" }}>
            <Table size="small" sx={{ minWidth: 1200 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t("home.productName")}</TableCell>
                  <TableCell>{t("home.link")}</TableCell>
                  <TableCell>{t("home.status")}</TableCell>
                  <TableCell>{t("home.createdAt")}</TableCell>
                  <TableCell>{t("home.plannedStartedAt")}</TableCell>
                  <TableCell>{t("home.plannedEndedAt")}</TableCell>
                  <TableCell>{t("home.orderNumTotal")}</TableCell>
                  <TableCell>{t("home.actions")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filtered.map((env, idx) => {
                  const uuid = env.requestUUID || "";
                  // In-app page of this link; the shareable address stays the
                  // short link the copy and QR actions hand out.
                  const pagePath = salePagePath(env.publicLink) || "";
                  return (
                    <TableRow
                      key={uuid || idx}
                      hover
                      onClick={() => {
                        if (!env.envStatus) {
                          showInactiveLinkError();
                          return;
                        }
                        if (pagePath) {
                          navigate(pagePath);
                        }
                      }}
                      sx={{ cursor: env.publicLink ? "pointer" : "default" }}
                    >
                      <TableCell>
                        <Link
                          href={env.envStatus ? addHostToHref(pagePath) : undefined}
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
                                  addHostToHref(env.publicLink)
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
                      <TableCell>{env.plannedStartedAt || "\u2014"}</TableCell>
                      <TableCell>{env.plannedEndedAt || "\u2014"}</TableCell>
                      <TableCell>
                        {env.orderTotal != null || env.totalProductQuantity != null
                          ? `${env.orderTotal ?? 0}/${env.totalProductQuantity ?? 0}`
                          : "\u2014"}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                          {showManage && (
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => openManage(env)}
                              sx={{ minWidth: 60, fontSize: "0.7rem" }}
                            >
                              {t("common.manage")}
                            </Button>
                          )}
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={!env.envStatus}
                            onClick={() => onEditEnv && onEditEnv(env)}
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
        </>
      )}
    </Stack>
  );
};

export default SaleEnvironmentsTable;
