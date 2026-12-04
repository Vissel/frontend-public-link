import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Menu,
  Select,
  Stack,
  SvgIcon,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import {
  describeAccountError,
  fetchAccountPage,
  fetchGrantableRoles,
} from "../api/userManageApi";
import PageContainer from "../components/PageContainer";
import RoleChipList from "../components/RoleChipList";
import SectionBlock from "../components/SectionBlock";
import CreateUserDialog from "../form/CreateUserDialog";
import EditAccountDialog from "../form/EditAccountDialog";
import ConfirmStatusDialog from "../form/ConfirmStatusDialog";
import RemoveAccountDialog from "../form/RemoveAccountDialog";
import ResetPasswordDialog from "../form/ResetPasswordDialog";
import RoleManageDialog from "../form/RoleManageDialog";
import { roleLabel } from "../util/roleLabels";

const DEFAULT_ROWS = 10;
const ROWS_PER_PAGE_OPTIONS = [5, 10, 25, 50];
const SEARCH_DEBOUNCE_MS = 1000;

/**
 * Vertical three-dot. @mui/icons-material is not a dependency of this project, so the
 * controls that need an icon declare it inline.
 */
const MoreVertIcon = (props) => (
  <SvgIcon viewBox="0 0 24 24" {...props}>
    <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
  </SvgIcon>
);

const DASH = "\u2014";

/**
 * Admin user management.
 *
 * Lists every sign-in account with its COMPLETE role set, so a seller who is also a
 * writer shows both, and each can be revoked on its own. Filters match membership rather
 * than the primary role: filtering WRITER finds user01 even though its primary role is
 * still SELLER.
 *
 * Every mutation is confirmed separately and reconciled from the set the server returns,
 * never from a local guess. That is what stops a failed revoke from leaving the table
 * showing a role the account still holds - or a successful one from leaving the row under
 * a filter it no longer matches, which is why the list is refetched after a change.
 *
 * Replaces the read-only user table that used to sit at the bottom of the workspace.
 */
const AdminUsersPage = () => {
  const { t } = useTranslation();

  const [accounts, setAccounts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(DEFAULT_ROWS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [filterUsername, setFilterUsername] = useState("");
  const [filterName, setFilterName] = useState("");
  const [filterEmail, setFilterEmail] = useState("");
  const [filterRole, setFilterRole] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [applied, setApplied] = useState({
    username: "",
    name: "",
    email: "",
    role: "",
    status: "",
  });

  const [grantableRoles, setGrantableRoles] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [roleTarget, setRoleTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [menuFor, setMenuFor] = useState(null);
  const previousSearchRef = useRef(applied.username);

  const filters = useMemo(
    () => ({
      username: applied.username,
      name: applied.name,
      email: applied.email,
      role: applied.role || null,
      active:
        applied.status === "active" ? true : applied.status === "inactive" ? false : null,
    }),
    [applied]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setApplied({
        username: filterUsername.trim(),
        name: filterName.trim(),
        email: filterEmail.trim(),
        role: filterRole,
        status: filterStatus,
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filterUsername, filterName, filterEmail, filterRole, filterStatus]);

  useEffect(() => {
    let cancelled = false;
    fetchGrantableRoles()
      .then((roles) => {
        if (!cancelled) setGrantableRoles(Array.isArray(roles) ? roles : []);
      })
      .catch((err) => {
        console.error("Failed to load the role list", err);
        // The table still renders without it: roles come from each account row, so a
        // failed picker load degrades to read-only rather than an empty screen.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await fetchAccountPage({
          page,
          size: rowsPerPage,
          filters,
        });
        if (cancelled) return;
        setAccounts(data?.listUser || []);
        setTotal(data?.total || 0);
      } catch (err) {
        console.error("Failed to fetch accounts", err);
        if (!cancelled) setError(describeAccountError(err, t));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    // A changed search belongs on the first page; asking for page 4 of a filter that
    // now matches two rows would show an empty table.
    const searchChanged = previousSearchRef.current !== filters.username;
    if (searchChanged && page !== 0) {
      previousSearchRef.current = filters.username;
      setPage(0);
      return;
    }
    previousSearchRef.current = filters.username;
    load();

    return () => {
      cancelled = true;
    };
  }, [filters, page, rowsPerPage, refreshKey, t]);

  const applyChange = useCallback(
    (updated) => {
      if (!updated?.username) {
        setRefreshKey((key) => key + 1);
        return;
      }
      setAccounts((current) =>
        current.map((row) => (row.username === updated.username ? { ...row, ...updated } : row))
      );
      // A revoke can move the primary role, which changes which filter row this account
      // matches - so the list is refetched rather than trusted to the local patch alone.
      setRefreshKey((key) => key + 1);
    },
    []
  );

  const announce = (message) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 4000);
  };

  const actionItems = (account) => [
    { key: "roles", label: t("adminUsers.action.addRole"), run: () => setRoleTarget(account) },
    { key: "edit", label: t("common.edit"), run: () => setEditTarget(account) },
    account.active === false
      ? { key: "status", label: t("adminUsers.status.activate"), run: () => setStatusTarget(account) }
      : { key: "status", label: t("adminUsers.status.deactivate"), run: () => setStatusTarget(account) },
    { key: "reset", label: t("adminHome.resetPassword"), run: () => setResetTarget(account) },
    { key: "remove", label: t("adminUsers.action.remove"), run: () => setRemoveTarget(account), danger: true },
  ];

  return (
    <PageContainer maxWidth="xl">
      <Stack spacing={3}>
        <SectionBlock
          title={t("adminUsers.title")}
          description={t("adminUsers.subtitle")}
          action={
            <Button variant="contained" onClick={() => setCreateOpen(true)}>
              {t("adminHome.createUser.button")}
            </Button>
          }
        >
          {notice && <Alert severity="success">{notice}</Alert>}
          {error && (
            <Alert severity="error" onClose={() => setError("")}>
              {error}
            </Alert>
          )}
        </SectionBlock>

        <SectionBlock
          title={t("adminUsers.accounts")}
          description={`${t("adminUsers.accountsDesc")} ${t("adminHome.total")} ${total}.`}
        >
          <Stack direction={{ xs: "column", sm: "row" }} spacing={2} useFlexGap sx={{ mb: 2 }}>
            <TextField
              label={t("adminHome.username")}
              size="small"
              value={filterUsername}
              onChange={(event) => setFilterUsername(event.target.value)}
              fullWidth
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputProps={{ enterKeyHint: "search" }}
            />
            <TextField
              label={t("adminHome.name")}
              size="small"
              value={filterName}
              onChange={(event) => setFilterName(event.target.value)}
              fullWidth
              inputProps={{ enterKeyHint: "search" }}
            />
            <TextField
              label={t("adminHome.email")}
              type="email"
              size="small"
              value={filterEmail}
              onChange={(event) => setFilterEmail(event.target.value)}
              fullWidth
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputProps={{ enterKeyHint: "search" }}
            />
            <FormControl size="small" sx={{ minWidth: { xs: "100%", sm: 160 } }}>
              <InputLabel id="filter-role-label">{t("adminHome.role")}</InputLabel>
              <Select
                labelId="filter-role-label"
                label={t("adminHome.role")}
                value={filterRole}
                onChange={(event) => setFilterRole(event.target.value)}
              >
                <MenuItem value="">{t("adminUsers.filter.anyRole")}</MenuItem>
                {grantableRoles.map((role) => (
                  <MenuItem key={role} value={role}>
                    {roleLabel(t, role)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: { xs: "100%", sm: 150 } }}>
              <InputLabel id="filter-status-label">{t("adminUsers.status.label")}</InputLabel>
              <Select
                labelId="filter-status-label"
                label={t("adminUsers.status.label")}
                value={filterStatus}
                onChange={(event) => setFilterStatus(event.target.value)}
              >
                <MenuItem value="">{t("adminUsers.filter.anyStatus")}</MenuItem>
                <MenuItem value="active">{t("common.active")}</MenuItem>
                <MenuItem value="inactive">{t("common.inactive")}</MenuItem>
              </Select>
            </FormControl>
          </Stack>

          <TableContainer sx={{ overflowX: "auto", overscrollBehavior: "contain" }}>
            <Table sx={{ minWidth: 900 }}>
              <TableHead>
                <TableRow>
                  <TableCell>{t("adminHome.username")}</TableCell>
                  <TableCell>{t("adminHome.name")}</TableCell>
                  <TableCell>{t("adminHome.email")}</TableCell>
                  <TableCell>{t("adminUsers.roles")}</TableCell>
                  <TableCell>{t("adminHome.status")}</TableCell>
                  <TableCell>{t("adminUsers.password")}</TableCell>
                  <TableCell align="right">{t("adminHome.action")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      {t("common.loading")}
                    </TableCell>
                  </TableRow>
                ) : accounts.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center">
                      {t("adminHome.noUsers")}
                    </TableCell>
                  </TableRow>
                ) : (
                  accounts.map((account, index) => (
                    <TableRow key={`${account.username}-${index}`}>
                      <TableCell>{account.username || DASH}</TableCell>
                      <TableCell>{account.name || DASH}</TableCell>
                      <TableCell>{account.email || DASH}</TableCell>
                      <TableCell onClick={(event) => event.stopPropagation()}>
                        {/* Read-only here: revoking a role from a table row would be a
                            one-click permission change. The dialog shows the whole set
                            and confirms each edit. */}
                        <RoleChipList roles={account.roles} dense />
                      </TableCell>
                      <TableCell>
                        <Chip
                          size="small"
                          color={account.active === false ? "default" : "success"}
                          label={account.active === false ? t("common.inactive") : t("common.active")}
                          clickable={false}
                          onClick={() => {}}
                        />
                      </TableCell>
                      <TableCell>
                        {/* Says whether the holder has chosen a password yet, not merely
                            yes/no: a pending flag is the reason a login goes to setup. */}
                        {account.mustChangePassword ? (
                          <Chip
                            size="small"
                            color="warning"
                            label={t("adminUsers.passwordPending")}
                            clickable={false}
                            onClick={() => {}}
                          />
                        ) : (
                          <Chip
                            size="small"
                            color="default"
                            label={t("adminUsers.passwordSet")}
                            clickable={false}
                            onClick={() => {}}
                          />
                        )}
                      </TableCell>
                      <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                        <Tooltip title={t("adminUsers.actions")}>
                          <IconButton
                            size="small"
                            aria-label={t("adminUsers.actionsFor", { username: account.username })}
                            onClick={(event) => setMenuFor({ account, anchor: event.currentTarget })}
                          >
                            <MoreVertIcon />
                          </IconButton>
                        </Tooltip>
                      </TableCell>
                    </TableRow>
                  ))
                )}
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
      </Stack>

      <Menu
        anchorEl={menuFor?.anchor || null}
        open={Boolean(menuFor)}
        onClose={() => setMenuFor(null)}
        slotProps={{
          paper: {
            sx: {
              maxWidth: "calc(100vw - 24px)",
              maxHeight: "calc(var(--vvh, 100dvh) - 24px)",
              overflowX: "hidden",
            },
          },
        }}
      >
        {menuFor?.account
          ? actionItems(menuFor.account).map((item) => (
              <MenuItem
                key={item.key}
                onClick={() => {
                  const account = menuFor.account;
                  setMenuFor(null);
                  item.run(account);
                }}
                sx={item.danger ? { color: "error.main" } : undefined}
              >
                <Typography variant="body2">{item.label}</Typography>
              </MenuItem>
            ))
          : null}
      </Menu>

      <RoleManageDialog
        open={Boolean(roleTarget)}
        account={roleTarget}
        grantableRoles={grantableRoles}
        onClose={() => setRoleTarget(null)}
        onChanged={(updated) => {
          applyChange(updated);
          announce(t("adminUsers.role.updated"));
        }}
      />

      <EditAccountDialog
        open={Boolean(editTarget)}
        account={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={(updated) => {
          applyChange(updated);
          announce(t("adminUsers.edit.saved"));
        }}
      />

      <ConfirmStatusDialog
        open={Boolean(statusTarget)}
        account={statusTarget}
        onClose={() => setStatusTarget(null)}
        onChanged={(updated) => {
          applyChange(updated);
          announce(
            updated?.active === false
              ? t("adminUsers.status.deactivated", { username: updated?.username || "" })
              : t("adminUsers.status.activated", { username: updated?.username || "" })
          );
        }}
      />

      <RemoveAccountDialog
        open={Boolean(removeTarget)}
        account={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onRemoved={(result) => {
          setAccounts((current) => current.filter((row) => row.username !== result?.username));
          setTotal((value) => Math.max(0, value - 1));
          announce(t("adminUsers.remove.done", { username: result?.username || "" }));
        }}
      />

      <ResetPasswordDialog
        open={Boolean(resetTarget)}
        account={resetTarget}
        onClose={() => setResetTarget(null)}
      />

      <CreateUserDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSuccess={() => {
          setRefreshKey((key) => key + 1);
          announce(t("adminUsers.created"));
        }}
      />
    </PageContainer>
  );
};

export default AdminUsersPage;
