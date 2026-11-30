import React, { useEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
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
import api from "../api";
import config from "../api/config";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import CreatePlanForm from "../form/CreatePlanForm";
import CreateSellerPlanDialog from "../form/CreateSellerPlanDialog";
import CreateUserDialog from "../form/CreateUserDialog";
import PaymentLinkResultDialog from "../form/PaymentLinkResultDialog";
import { CountdownBadge } from "../components/CountdownTimer";
import ShareLinkQrButton from "../components/ShareLinkQrButton";
import ProductTitleEditor from "../components/ProductTitleEditor";
import { useTranslation } from "react-i18next";

const DEFAULT_ENTRY_ROWS = 10;
const DEFAULT_USER_ROWS = 10;
const USER_OPTION_PAGE_SIZE = 100;
const ROWS_PER_PAGE_OPTIONS = [5, 10, 25, 50];
const SEARCH_DEBOUNCE_MS = 1000;

const buildSearchRequestConfig = (searchText) => {
  const trimmedSearchText = searchText.trim();

  if (!trimmedSearchText) {
    return undefined;
  }

  return {
    params: {
      search: trimmedSearchText,
    },
  };
};

const buildEnvironmentPaginationPayload = (page, size, filters = {}) => ({
  page: page + 1,
  size,
  listData: [
    {
      createdAt: filters.createdAt || null,
      createdBy: filters.createdBy || null,
      sellerName: filters.sellerName || null,
      requestUuid: filters.requestUuid || null,
    },
  ],
});

const buildUserPaginationPayload = (page, size, filters = {}) => ({
  page,
  size,
  listData: [
    {
      username: filters.username || null,
      name: filters.name || null,
      email: filters.email || null,
      role: filters.role || null,
    },
  ],
});

const fetchEnvironmentPage = async (contextPath, page, size, searchText = "", filters = {}) => {
  const res = await api.post(
    `${contextPath}/admin/v1/getEnvironments`,
    buildEnvironmentPaginationPayload(page, size, filters),
    buildSearchRequestConfig(searchText)
  );

  return {
    items: res.data?.listSaleEnv || [],
    total: res.data?.total || 0,
  };
};

const fetchUserPage = async (contextPath, page, size, searchText = "", filters = {}) => {
  const res = await api.post(
    `${contextPath}/admin/v1/listUser`,
    buildUserPaginationPayload(page, size, filters),
    buildSearchRequestConfig(searchText)
  );

  return {
    items: res.data?.listUser || [],
    total: res.data?.total || 0,
  };
};

const fetchAllUserOptions = async (contextPath) => {
  let page = 0;
  let total = 0;
  let collectedUsers = [];

  do {
    const { items, total: nextTotal } = await fetchUserPage(
      contextPath,
      page,
      USER_OPTION_PAGE_SIZE
    );
    total = nextTotal;
    collectedUsers = [...collectedUsers, ...items];
    page += 1;
  } while (collectedUsers.length < total && total > 0);

  return collectedUsers;
};

const AdminHomePage = () => {
  const [openDialog, setOpenDialog] = useState(false);
  const [entries, setEntries] = useState([]);
  const [entryTotal, setEntryTotal] = useState(0);
  const [entryPage, setEntryPage] = useState(0);
  const [entryRowsPerPage, setEntryRowsPerPage] = useState(DEFAULT_ENTRY_ROWS);
  const [entrySearchText, setEntrySearchText] = useState("");
  const [entryAppliedSearchText, setEntryAppliedSearchText] = useState("");
  const [filterCreatedBy, setFilterCreatedBy] = useState("");
  const [filterSellerName, setFilterSellerName] = useState("");
  const [filterRequestUuid, setFilterRequestUuid] = useState("");
  const [appliedFilterCreatedBy, setAppliedFilterCreatedBy] = useState("");
  const [appliedFilterSellerName, setAppliedFilterSellerName] = useState("");
  const [appliedFilterRequestUuid, setAppliedFilterRequestUuid] = useState("");
  const [users, setUsers] = useState([]);
  const [userOptions, setUserOptions] = useState([]);
  const [userPage, setUserPage] = useState(0);
  const [userRowsPerPage, setUserRowsPerPage] = useState(DEFAULT_USER_ROWS);
  const [userSearchText, setUserSearchText] = useState("");
  const [userAppliedSearchText, setUserAppliedSearchText] = useState("");
  const [filterUsername, setFilterUsername] = useState("");
  const [filterName, setFilterName] = useState("");
  const [filterEmail, setFilterEmail] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [appliedFilterUsername, setAppliedFilterUsername] = useState("");
  const [appliedFilterName, setAppliedFilterName] = useState("");
  const [appliedFilterEmail, setAppliedFilterEmail] = useState("");
  const [appliedFilterRole, setAppliedFilterRole] = useState("");
  const [userTotal, setUserTotal] = useState(0);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [userError, setUserError] = useState("");
  const [copiedKey, setCopiedKey] = useState("");
  const [openPlanDialog, setOpenPlanDialog] = useState(false);
  const [openPlanResult, setOpenPlanResult] = useState(false);
  const [planResult, setPlanResult] = useState(null);
  const [planError, setPlanError] = useState("");
  const [resetTarget, setResetTarget] = useState(null);
  const [resetResult, setResetResult] = useState(null);
  const [resetError, setResetError] = useState("");
  const [resetting, setResetting] = useState(false);
  const [openCreateUser, setOpenCreateUser] = useState(false);
  // Bumped after an account is created so both the table and the seller-form
  // options reload without the admin having to refresh the page.
  const [userRefreshKey, setUserRefreshKey] = useState(0);
  const contextPath = "/publiclink";
  const frontendOrigin = window.location.origin;
  const previousEntrySearchRef = useRef(entryAppliedSearchText);
  const previousUserSearchRef = useRef(userAppliedSearchText);
  const navigate = useNavigate();
  const { t } = useTranslation();

  const addHostToHref = (contextString) => {
    if (!contextString) {
      return "";
    }

    return /^https?:\/\//i.test(contextString)
      ? contextString
      : `${frontendOrigin}${contextString}`;
  };

  const handleCopyText = (key, text) => {
    if (!text) return;
    const markCopied = () => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 2000);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(markCopied)
        .catch(() => {
          const textArea = document.createElement("textarea");
          textArea.value = text;
          textArea.style.position = "fixed";
          textArea.style.opacity = "0";
          document.body.appendChild(textArea);
          textArea.select();
          try {
            document.execCommand("copy");
            markCopied();
          } catch (e) {
            console.error("Copy failed", e);
          } finally {
            document.body.removeChild(textArea);
          }
        });
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = text;
      textArea.style.position = "fixed";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand("copy");
        markCopied();
      } catch (e) {
        console.error("Copy failed", e);
      } finally {
        document.body.removeChild(textArea);
      }
    }
  };

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setEntryAppliedSearchText(entrySearchText);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [entrySearchText]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setAppliedFilterCreatedBy(filterCreatedBy);
      setAppliedFilterSellerName(filterSellerName);
      setAppliedFilterRequestUuid(filterRequestUuid);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [filterCreatedBy, filterSellerName, filterRequestUuid]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setUserAppliedSearchText(userSearchText);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [userSearchText]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setAppliedFilterUsername(filterUsername);
      setAppliedFilterName(filterName);
      setAppliedFilterEmail(filterEmail);
      setAppliedFilterRole(filterRole);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [filterUsername, filterName, filterEmail, filterRole]);

  useEffect(() => {
    const loadEntries = async () => {
      try {
        setError("");
        const { items, total } = await fetchEnvironmentPage(
          contextPath,
          entryPage,
          entryRowsPerPage,
          entryAppliedSearchText,
          {
            createdBy: appliedFilterCreatedBy || null,
            sellerName: appliedFilterSellerName || null,
            requestUuid: appliedFilterRequestUuid || null,
          }
        );
        setEntries(items);
        setEntryTotal(total);
      } catch (err) {
        console.error("Failed to fetch records", err);
        setError(t("adminHome.errors.fetchRecords"));
      }
    };

    const didSearchChange =
      previousEntrySearchRef.current !== entryAppliedSearchText;

    if (didSearchChange && entryPage !== 0) {
      previousEntrySearchRef.current = entryAppliedSearchText;
      setEntryPage(0);
      return;
    }

    previousEntrySearchRef.current = entryAppliedSearchText;
    loadEntries();
  }, [contextPath, entryAppliedSearchText, entryPage, entryRowsPerPage, appliedFilterCreatedBy, appliedFilterSellerName, appliedFilterRequestUuid]);

  useEffect(() => {
    const loadUsers = async () => {
      try {
        setUserError("");
        const { items, total } = await fetchUserPage(
          contextPath,
          userPage,
          userRowsPerPage,
          userAppliedSearchText,
          {
            username: appliedFilterUsername || null,
            name: appliedFilterName || null,
            email: appliedFilterEmail || null,
            role: appliedFilterRole || null,
          }
        );
        setUsers(items);
        setUserTotal(total);
      } catch (err) {
        console.error("Failed to fetch users", err);
        setUserError(t("adminHome.errors.fetchUsers"));
      }
    };

    const didSearchChange =
      previousUserSearchRef.current !== userAppliedSearchText;

    if (didSearchChange && userPage !== 0) {
      previousUserSearchRef.current = userAppliedSearchText;
      setUserPage(0);
      return;
    }

    previousUserSearchRef.current = userAppliedSearchText;
    loadUsers();
  }, [contextPath, userAppliedSearchText, userPage, userRowsPerPage, appliedFilterUsername, appliedFilterName, appliedFilterEmail, appliedFilterRole, userRefreshKey]);

  useEffect(() => {
    const loadUserOptions = async () => {
      try {
        const items = await fetchAllUserOptions(contextPath);
        setUserOptions(items);
      } catch (err) {
        console.error("Failed to fetch users for seller form", err);
      }
    };

    loadUserOptions();
  }, [contextPath, userRefreshKey]);

  const handleSellerFormSuccess = async ({ message }) => {
    setSuccessMessage(message || t("adminHome.success.generated"));

    if (entryPage !== 0) {
      setEntryPage(0);
      return;
    }

    try {
      setError("");
      const { items, total } = await fetchEnvironmentPage(
        contextPath,
        0,
        entryRowsPerPage,
        entryAppliedSearchText,
        {
          createdBy: appliedFilterCreatedBy || null,
          sellerName: appliedFilterSellerName || null,
          requestUuid: appliedFilterRequestUuid || null,
        }
      );
      setEntries(items);
      setEntryTotal(total);
    } catch (err) {
      console.error("Failed to refresh records", err);
      setError(t("adminHome.errors.refreshRecords"));
    }
  };

  const handleSaveProductTitle = async (productId, title) => {
    const response = await api.post(`${contextPath}/admin/v1/product/title`, { productId, title });
    return response.data?.productName || title;
  };

  const applySavedProductTitle = (productId, productName) => {
    setEntries((current) => current.map((entry) => (
      String(entry.productId) === String(productId) ? { ...entry, productName } : entry
    )));
    setSuccessMessage(t("productTitle.saved"));
  };

  const handleEntrySearchKeyDown = (event) => {
    if (event.key === "Enter") {
      setEntryAppliedSearchText(entrySearchText);
    }
  };

  const handleUserSearchKeyDown = (event) => {
    if (event.key === "Enter") {
      setUserAppliedSearchText(userSearchText);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    setResetting(true);
    setResetError("");
    setResetResult(null);
    try {
      const res = await api.post(`${contextPath}/admin/v1/user/resetPassword`, {
        username: resetTarget.username,
      });
      setResetResult(res.data);
    } catch (err) {
      console.error("Reset password failed", err);
      setResetError(
        err?.response?.data?.errorMessage ||
        err?.response?.data?.message ||
        t("adminHome.errors.resetPassword")
      );
    } finally {
      setResetting(false);
    }
  };

  return (
    <PageContainer maxWidth="xl">
      <Stack spacing={3}>
        <SectionBlock
          title={t("adminHome.title")}
          description={t("adminHome.subtitle")}
          action={
            <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
              <Button
                variant="outlined"
                onClick={() => navigate("/notification")}
              >
                {t("adminHome.sendNotification")}
              </Button>
              <Button
                variant="outlined"
                onClick={() => {
                  setSuccessMessage("");
                  setPlanError("");
                  setPlanResult(null);
                  setOpenPlanDialog(true);
                }}
              >
                {t("adminHome.createPaymentPlan")}
              </Button>
              <Button
                variant="contained"
                onClick={() => {
                  setSuccessMessage("");
                  setOpenDialog(true);
                }}
              >
                {t("adminHome.generateProductLink")}
              </Button>
            </Stack>
          }
        >
          {successMessage && (
            <Alert severity="success">{successMessage}</Alert>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {t("adminHome.tableNote")}
          </Typography>
        </SectionBlock>

        <CreatePlanForm
          open={openDialog}
          onClose={() => setOpenDialog(false)}
          onSuccess={handleSellerFormSuccess}
          users={userOptions}
        />

        {/* Create payment plan for a seller, then show the payment URL to send */}
        <CreateSellerPlanDialog
          open={openPlanDialog}
          onClose={() => setOpenPlanDialog(false)}
          users={userOptions}
          onSuccess={(result) => {
            setOpenPlanDialog(false);
            setPlanResult(result);
            setPlanError("");
            setOpenPlanResult(true);
          }}
          onError={(message) => {
            setOpenPlanDialog(false);
            setPlanResult(null);
            setPlanError(message);
            setOpenPlanResult(true);
          }}
        />
        <PaymentLinkResultDialog
          open={openPlanResult}
          onClose={() => setOpenPlanResult(false)}
          result={planResult}
          errorMessage={planError}
        />

        <SectionBlock
          title={t("adminHome.generatedLinks")}
          description={`${t("adminHome.generatedLinksDesc")} ${t("adminHome.total")} ${entryTotal}.`}
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField
              label={t("adminHome.createdBy")}
              size="small"
              value={filterCreatedBy}
              onChange={(e) => setFilterCreatedBy(e.target.value)}
              onKeyDown={handleEntrySearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.sellerName")}
              size="small"
              value={filterSellerName}
              onChange={(e) => setFilterSellerName(e.target.value)}
              onKeyDown={handleEntrySearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.requestUuid")}
              size="small"
              value={filterRequestUuid}
              onChange={(e) => setFilterRequestUuid(e.target.value)}
              onKeyDown={handleEntrySearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.searchLinks")}
              placeholder={t("adminHome.searchPlaceholder")}
              value={entrySearchText}
              onChange={(event) => setEntrySearchText(event.target.value)}
              onKeyDown={handleEntrySearchKeyDown}
              size="small"
              fullWidth
              disabled
            />
          </Stack>
          <TableContainer sx={{ overflowX: "auto" }}>
            <Table sx={{ minWidth: 900 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t("adminHome.createdAt")}</TableCell>
                  <TableCell>{t("adminHome.plannedEnd")}</TableCell>
                  <TableCell>{t("adminHome.sellerName")}</TableCell>
                  <TableCell>{t("adminHome.productName")}</TableCell>
                  <TableCell>{t("adminHome.totalPrice")}</TableCell>
                  <TableCell>{t("adminHome.sellerAuth")}</TableCell>
                  <TableCell>{t("adminHome.sellerAuthExpire")}</TableCell>
                  <TableCell>{t("adminHome.requestUuid")}</TableCell>
                  <TableCell>{t("adminHome.publicLink")}</TableCell>
                  <TableCell>{t("adminHome.createdBy")}</TableCell>
                  <TableCell>{t("adminHome.status")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={11} align="center">
                      {t("adminHome.noRecords")}
                    </TableCell>
                  </TableRow>
                ) : (
                  entries.map((entry, idx) => (
                    <TableRow
                      key={idx}
                      hover
                      sx={{ cursor: "pointer" }}
                      onClick={() => navigate(`/environmentDetail?requestUuid=${entry.requestUUID}`)}
                    >
                      <TableCell>{entry.createdAt}</TableCell>
                      <TableCell>
                        {entry.plannedEndedAt ? (
                          <Stack spacing={0.25}>
                            <CountdownBadge targetDate={entry.plannedEndedAt} />
                            <Typography variant="caption" color="text.secondary">
                              {entry.plannedEndedAt}
                            </Typography>
                          </Stack>
                        ) : (
                          "-"
                        )}
                      </TableCell>
                      <TableCell>{entry.sellerName}</TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        <ProductTitleEditor
                          productId={entry.productId}
                          productName={entry.productName}
                          onSave={handleSaveProductTitle}
                          onSaved={(productName) => applySavedProductTitle(entry.productId, productName)}
                        />
                      </TableCell>
                      <TableCell>
                        {entry.totalPrice != null
                          ? `${Number(entry.totalPrice).toLocaleString()}`
                          : "-"}
                      </TableCell>
                      <TableCell>
                        {entry.sellerAuthLink ? (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyText(`auth-${entry.requestUUID}`, addHostToHref(entry.sellerAuthLink));
                            }}
                            sx={{ minWidth: 60, fontSize: "0.7rem" }}
                          >
                            {copiedKey === `auth-${entry.requestUUID}`
                              ? t("common.copied")
                              : t("common.copy")}
                          </Button>
                        ) : (
                          "\u2014"
                        )}
                      </TableCell>
                      <TableCell>{entry.sellerAuthLinkExpire}</TableCell>
                      <TableCell>
                        {entry.requestUUID ? (
                          <Button
                            size="small"
                            variant="outlined"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyText(`uuid-${entry.requestUUID}`, entry.requestUUID);
                            }}
                            sx={{ minWidth: 60, fontSize: "0.7rem" }}
                          >
                            {copiedKey === `uuid-${entry.requestUUID}`
                              ? t("common.copied")
                              : entry.requestUUID.slice(-4)}
                          </Button>
                        ) : (
                          "\u2014"
                        )}
                      </TableCell>
                      <TableCell>
                        {entry.publicLink ? (
                          <Stack direction="row" spacing={0.5} alignItems="center">
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleCopyText(`pub-${entry.requestUUID}`, addHostToHref(entry.publicLink));
                              }}
                              sx={{ minWidth: 60, fontSize: "0.7rem" }}
                            >
                              {copiedKey === `pub-${entry.requestUUID}`
                                ? t("common.copied")
                                : t("common.copy")}
                            </Button>
                            <ShareLinkQrButton url={addHostToHref(entry.publicLink)} />
                          </Stack>
                        ) : (
                          "\u2014"
                        )}
                      </TableCell>
                      <TableCell>{entry.createdBy || "\u2014"}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={entry.envStatus ? "success" : "default"}
                          label={entry.envStatus ? t("common.active") : t("common.inactive")}
                          onClick={() => { }}
                          clickable={false}
                        />
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={entryTotal}
            page={entryPage}
            onPageChange={(_, nextPage) => setEntryPage(nextPage)}
            rowsPerPage={entryRowsPerPage}
            onRowsPerPageChange={(event) => {
              setEntryRowsPerPage(Number(event.target.value));
              setEntryPage(0);
            }}
            rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
          />
        </SectionBlock>

        <SectionBlock
          title={t("adminHome.userList")}
          description={`${t("adminHome.userListDesc")} ${t("adminHome.total")} ${userTotal}.`}
          action={
            <Button
              variant="contained"
              onClick={() => {
                setUserError("");
                setOpenCreateUser(true);
              }}
            >
              {t("adminHome.createUser.button")}
            </Button>
          }
        >
          {userError && <Alert severity="error">{userError}</Alert>}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField
              label={t("adminHome.username")}
              size="small"
              value={filterUsername}
              onChange={(e) => setFilterUsername(e.target.value)}
              onKeyDown={handleUserSearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.name")}
              size="small"
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
              onKeyDown={handleUserSearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.email")}
              size="small"
              value={filterEmail}
              onChange={(e) => setFilterEmail(e.target.value)}
              onKeyDown={handleUserSearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.role")}
              size="small"
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              onKeyDown={handleUserSearchKeyDown}
              fullWidth
            />
            <TextField
              label={t("adminHome.searchUsers")}
              placeholder={t("adminHome.searchPlaceholder")}
              value={userSearchText}
              onChange={(event) => setUserSearchText(event.target.value)}
              onKeyDown={handleUserSearchKeyDown}
              size="small"
              fullWidth
            />
          </Stack>
          <TableContainer
            sx={{
              overflowX: "auto",
              maxHeight: 360,
            }}
          >
            <Table stickyHeader sx={{ minWidth: 640 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t("adminHome.username")}</TableCell>
                  <TableCell>{t("adminHome.name")}</TableCell>
                  <TableCell>{t("adminHome.email")}</TableCell>
                  <TableCell>{t("adminHome.role")}</TableCell>
                  <TableCell align="right">{t("adminHome.action")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {users.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center">
                      {t("adminHome.noUsers")}
                    </TableCell>
                  </TableRow>
                ) : (
                  users.map((user, idx) => (
                    <TableRow key={`${user.username || "user"}-${idx}`} hover>
                      <TableCell>{user.username || "-"}</TableCell>
                      <TableCell>{user.name || "-"}</TableCell>
                      <TableCell>{user.email || "-"}</TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={user.role === "SELLER" ? "primary" : "default"}
                          label={user.role || "Unknown"}
                          onClick={() => { }}
                          clickable={false}
                        />
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => {
                            setResetTarget(user);
                            setResetResult(null);
                            setResetError("");
                          }}
                        >
                          {t("adminHome.resetPassword")}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={userTotal}
            page={userPage}
            onPageChange={(_, nextPage) => setUserPage(nextPage)}
            rowsPerPage={userRowsPerPage}
            onRowsPerPageChange={(event) => {
              setUserRowsPerPage(Number(event.target.value));
              setUserPage(0);
            }}
            rowsPerPageOptions={ROWS_PER_PAGE_OPTIONS}
          />
        </SectionBlock>
      </Stack>

      {/* Admin-created account: the dialog returns a single-use setup link so
          the new seller/buyer sets their own password. */}
      <CreateUserDialog
        open={openCreateUser}
        onClose={() => setOpenCreateUser(false)}
        onSuccess={() => setUserRefreshKey((prev) => prev + 1)}
      />

      {/* Admin-triggered password reset: invalidates the account's password
          and returns a single-use setup link to forward to the user. */}
      <Dialog open={Boolean(resetTarget)} onClose={resetting ? undefined : () => setResetTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {t("adminHome.resetPasswordTitle", { username: resetTarget?.username || "" })}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {resetError && <Alert severity="error">{resetError}</Alert>}
            {resetResult ? (
              <>
                <Alert severity="success">{t("adminHome.resetPasswordSuccess")}</Alert>
                <TextField
                  label={t("adminHome.setupLink")}
                  value={resetResult.setupLink || ""}
                  fullWidth
                  multiline
                  rows={2}
                  InputProps={{ readOnly: true }}
                />
                <Button
                  variant="outlined"
                  onClick={() => handleCopyText(`reset-${resetResult.username}`, resetResult.setupLink)}
                  sx={{ alignSelf: "flex-start" }}
                >
                  {copiedKey === `reset-${resetResult.username}` ? t("common.copied") : t("common.copy")}
                </Button>
              </>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t("adminHome.resetPasswordConfirm", { username: resetTarget?.username || "" })}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResetTarget(null)} disabled={resetting}>{t("common.close")}</Button>
          {!resetResult && (
            <Button onClick={handleResetPassword} variant="contained" disabled={resetting}>
              {resetting ? t("common.loading") : t("adminHome.resetPassword")}
            </Button>
          )}
          {resetResult && (
            <Button onClick={() => setResetTarget(null)} variant="contained">{t("common.done")}</Button>
          )}
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
};

export default AdminHomePage;
