/**
 * Maps a news-app failure onto a localised sentence.
 *
 * Every refusal arrives as `{code, message}` with the code being the stable
 * reason the server recorded (STALE_VERSION, DELETE_WINDOW_CLOSED,
 * PENDING_REQUEST, RELOAD_REQUIRED, RESTORE_WINDOW_CLOSED, ...). Preferring the
 * code over the bare HTTP status is what lets the UI say "the 12 hour window has
 * closed" instead of "something went wrong" for three different 409s.
 */
export const newsErrorMessage = (error, t, fallbackKey = "news.errors.submit") => {
    const status = error?.response?.status;
    const code = error?.response?.data?.code;

    if (code === "DELETE_WINDOW_CLOSED") return t("news.errors.windowClosed");
    if (code === "PENDING_REQUEST") return t("news.errors.alreadyPending");
    if (code === "RELOAD_REQUIRED") return t("news.errors.reloadRequired");
    if (code === "RESTORE_WINDOW_CLOSED") return t("news.errors.restoreWindow");
    if (code === "STALE_VERSION" || code === "DELETION_CHANGED") return t("news.errors.stale");
    if (code === "POST_DELETED") return t("news.errors.deleted");
    if (code === "NOT_OWNER" || code === "NOT_AUTHORISED") return t("news.errors.notAuthor");

    if (status === 401) return t("news.errors.forbidden");
    if (status === 403) return t("news.errors.notAuthor");
    if (status === 404) return t("news.errors.notFound");
    if (status === 409) return t("news.errors.stale");
    if (status === 410) return t("news.errors.deleted");
    if (status === 413) return t("news.errors.tooLarge");
    if (status === 415) return t("news.errors.filetype");
    if (status === 428) return t("news.errors.reloadRequired");
    return t(fallbackKey);
};

/**
 * True when the failure means the caller's copy of the post is out of date, so
 * the page should reload instead of asking the user to try the same thing again.
 */
export const isStaleNewsError = (error) => {
    const status = error?.response?.status;
    const code = error?.response?.data?.code;
    return (
        code === "STALE_VERSION" ||
        code === "DELETION_CHANGED" ||
        code === "RELOAD_REQUIRED" ||
        status === 409 ||
        status === 428
    );
};
