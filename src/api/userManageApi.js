import api from "./index";

/**
 * Admin account management API.
 *
 * Every call goes through the workspace's admin namespace (`/publiclink/admin/v1/**`),
 * which the gateway restricts to the admin authorities, so a seller's token is refused
 * before it reaches publiclink-app. The acting admin is never sent in the body: the
 * gateway forwards the identity from the validated JWT, and the account service uses it
 * as the actor of every mutation (that is what makes it refuse an admin editing their
 * own account).
 *
 * Responses keep the service's `Result` envelope, because a refusal here carries a
 * reason an administrator has to read verbatim - "this is the last active
 * administrator" is actionable, a bare 409 is not. Success therefore lives on
 * `data.data`; `unwrap` hides that so callers read a plain payload.
 */

const BASE = "/publiclink/admin/v1/userManage";

/** Throws the server's own reason when there is one, so the dialog can show it. */
const unwrap = (response) => {
  const envelope = response?.data;
  if (envelope && Object.prototype.hasOwnProperty.call(envelope, "success")) {
    if (!envelope.success) {
      const error = new Error(envelope.errorMessage || "The request failed.");
      error.response = { data: envelope, status: envelope.errorCode || 400 };
      throw error;
    }
    return envelope.data;
  }
  // A gateway or proxy that answered outside the service returns a bare body.
  return envelope;
};

/** Role names the admin may grant, straight from the shared registry. */
export const fetchGrantableRoles = async () => unwrap(await api.get(`${BASE}/roles`));

export const fetchAccountPage = async ({ page = 0, size = 10, filters = {} } = {}) =>
  unwrap(
    await api.post(`${BASE}/list`, {
      page,
      size,
      listData: [
        {
          username: filters.username || null,
          name: filters.name || null,
          email: filters.email || null,
          role: filters.role || null,
          active: filters.active ?? null,
        },
      ],
    })
  );

/** Adds one role; every other role the account holds is left alone. */
export const addAccountRole = async (username, role) =>
  unwrap(await api.post(`${BASE}/roles/add`, { username, role }));

/** Removes one role; every other role the account holds is left alone. */
export const revokeAccountRole = async (username, role) =>
  unwrap(await api.post(`${BASE}/roles/revoke`, { username, role }));

export const setAccountActive = async (username, active) =>
  unwrap(await api.post(`${BASE}/status`, { username, active }));

export const updateAccount = async (username, { name, email }) =>
  unwrap(await api.post(`${BASE}/update`, { username, name, email }));

/**
 * Deletes the sign-in identity. Business records are kept on purpose, so sale history
 * stays explainable; the response reports whether a business row survived.
 */
export const removeAccount = async (username) =>
  unwrap(await api.post(`${BASE}/remove`, { username }));

/**
 * Maps a failed call onto copy the admin can act on.
 *
 * A refusal from the account service arrives with a real sentence in `errorMessage`
 * (self-guard, last administrator, unknown role), which is always the better answer
 * than a status. Only when that is absent does the status stand in for it.
 */
export const describeAccountError = (error, t) => {
  const body = error?.response?.data;
  if (body?.errorMessage) return body.errorMessage;
  if (typeof body === "string" && body) return body;

  const status = error?.response?.status;
  if (status === 403) return t("adminUsers.errors.forbidden");
  if (status === 404) return t("adminUsers.errors.notFound");
  if (status === 409) return t("adminUsers.errors.conflict");
  if (status === 502 || status === 503 || status === 504) {
    return t("adminUsers.errors.accountServiceDown");
  }
  if (!error?.response) return t("adminUsers.errors.noResponse");
  return t("adminUsers.errors.failed");
};
