import React, { useCallback, useEffect, useState } from "react";
import {
    Alert,
    Box,
    Button,
    ButtonBase,
    Collapse,
    Stack,
    TextField,
    Typography,
} from "@mui/material";
import { pubApi } from "../api";
import { useAuth } from "../AuthContext";
import PageContainer from "../components/PageContainer";
import SectionBlock from "../components/SectionBlock";
import ChangePasswordCard from "../components/ChangePasswordCard";
import ExpandChevron from "../components/ExpandChevron";
import TransferInfoManager from "../components/TransferInfoManager";
import { useTranslation } from "react-i18next";

const ACCOUNT = "/api/v1/account";
const ACCOUNT_FORM_ID = "self-account-profile-form";

// Same rules the server applies (SelfAccountService.normalizeEmail), so a bad
// address is caught while it is being typed instead of after a round trip.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LENGTH = 100;

/** "" when the address is acceptable or absent, otherwise the reason key. */
const emailProblem = (value) => {
    const email = (value || "").trim();
    if (!email) return "";
    if (email.length > MAX_EMAIL_LENGTH) return "tooLong";
    if (!EMAIL_PATTERN.test(email)) return "invalid";
    if (email.startsWith(".") || email.endsWith(".") || email.includes("..")) return "invalid";
    if (email[email.indexOf("@") - 1] === ".") return "invalid";
    return "";
};

/**
 * The account's own page, opened from the identity block of the header account
 * menu. Serves both roles: the display name and (one-time) email every account
 * may set, the password card, and - for a seller - the transfer accounts.
 * The plans the account holds and the yoga payment plans it issues live on the
 * Manage page, which keeps this page about the identity itself.
 */
const SelfAccountPage = () => {
    const { t } = useTranslation();
    const { userRole } = useAuth();

    const [profile, setProfile] = useState(null);
    const [form, setForm] = useState({ name: "", email: "" });
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    // Collapsed by default exactly like the password card: the profile form
    // only takes the space of its heading until the account asks for it.
    const [accountExpanded, setAccountExpanded] = useState(false);

    const isSeller = String(profile?.role || userRole || "").toUpperCase() === "SELLER";
    const dirty = Boolean(profile)
        && (form.name !== (profile.name || "") || form.email !== (profile.email || ""));
    // a locked email is shown as stored and is never re-validated
    const emailProblemKey = profile?.emailLocked ? "" : emailProblem(form.email);
    const emailErrorText = emailProblemKey === "tooLong"
        ? t("selfAccount.errors.emailTooLong")
        : emailProblemKey
            ? t("selfAccount.errors.emailInvalid")
            : "";

    const loadProfile = useCallback(async () => {
        try {
            const res = await pubApi.get(`${ACCOUNT}/self`);
            const next = res.data || null;
            setProfile(next);
            setForm({ name: next?.name || "", email: next?.email || "" });
            return next;
        } catch (err) {
            console.error("Failed to load own profile", err);
            setError(err?.response?.data?.errorMessage || t("selfAccount.errors.load"));
            return null;
        }
    }, [t]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        (async () => {
            await loadProfile();
            if (!cancelled) setLoading(false);
        })();
        return () => {
            cancelled = true;
        };
    }, [loadProfile, userRole]);

    const handleSaveProfile = async () => {
        if (!form.name.trim()) {
            setError(t("selfAccount.nameRequired"));
            return;
        }
        if (emailProblem(form.email)) {
            // the field already says why and the button is disabled; this only
            // keeps a stale state from ever reaching the server
            return;
        }
        setSaving(true);
        setError("");
        try {
            const res = await pubApi.post(`${ACCOUNT}/profile`, {
                name: form.name.trim(),
                // an account that already has an email never sends a different one
                email: profile?.emailLocked ? undefined : form.email.trim(),
            });
            const next = res.data || null;
            if (next) {
                setProfile(next);
                setForm({ name: next.name || "", email: next.email || "" });
            }
            setNotice(t("selfAccount.saved"));
        } catch (err) {
            console.error("Save profile failed", err);
            setError(err?.response?.data?.errorMessage || t("selfAccount.errors.save"));
        } finally {
            setSaving(false);
        }
    };

    return (
        <PageContainer maxWidth="md">
            <Stack spacing={3}>
                <Box>
                    <Typography variant="h3" gutterBottom>
                        {t("selfAccount.title")}
                    </Typography>
                    <Typography variant="body1" color="text.secondary">
                        {t("selfAccount.subtitle")}
                    </Typography>
                </Box>

                {error && <Alert severity="error" onClose={() => setError("")}>{error}</Alert>}
                {notice && <Alert severity="success" onClose={() => setNotice("")}>{notice}</Alert>}

                <SectionBlock contentSpacing={2}>
                    <ButtonBase
                        onClick={() => setAccountExpanded((prev) => !prev)}
                        aria-expanded={accountExpanded}
                        aria-controls={ACCOUNT_FORM_ID}
                        // Named after the section so it is distinguishable from
                        // the password card's own toggle for screen readers.
                        aria-label={`${t("selfAccount.accountTitle")} — ${accountExpanded
                            ? t("common.collapse")
                            : t("common.expand")}`}
                        sx={{
                            width: "100%",
                            justifyContent: "space-between",
                            alignItems: { xs: "flex-start", sm: "center" },
                            gap: 2,
                            textAlign: "left",
                            flexDirection: { xs: "column", sm: "row" },
                            px: 1,
                            py: 0.5,
                            mx: -1,
                            borderRadius: 2,
                        }}
                    >
                        <Stack spacing={0.75}>
                            <Typography variant="h4">{t("selfAccount.accountTitle")}</Typography>
                            <Typography variant="body1" color="text.secondary">
                                {accountExpanded
                                    ? t("selfAccount.accountDesc")
                                    : t("selfAccount.accountCollapsedHint")}
                            </Typography>
                        </Stack>
                        <ExpandChevron expanded={accountExpanded} />
                    </ButtonBase>

                    <Collapse in={accountExpanded} unmountOnExit>
                        <Stack id={ACCOUNT_FORM_ID} spacing={2} pt={1}>
                            {/* The login name identifies the account everywhere and
                                is never editable. The role is not displayed: it is
                                what already decides which sections this page shows. */}
                            <TextField
                                size="small"
                                label={t("selfAccount.username")}
                                value={profile?.username || ""}
                                disabled
                                fullWidth
                            />

                            <TextField
                                label={t("selfAccount.fullName")}
                                value={form.name}
                                onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                fullWidth
                                required
                                autoComplete="name"
                            />

                            <TextField
                                label={t("selfAccount.email")}
                                value={form.email}
                                onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                                fullWidth
                                type="email"
                                autoComplete="email"
                                autoCapitalize="none"
                                autoCorrect="off"
                                spellCheck={false}
                                disabled={Boolean(profile?.emailLocked)}
                                error={Boolean(emailErrorText)}
                                helperText={emailErrorText || (profile?.emailLocked
                                    ? t("selfAccount.emailLockedHint")
                                    : t("selfAccount.emailAddHint"))}
                            />

                            <Stack direction="row">
                                <Button
                                    variant="contained"
                                    onClick={handleSaveProfile}
                                    disabled={saving || loading || !dirty || Boolean(emailProblemKey)}
                                >
                                    {saving ? t("common.saving") : t("selfAccount.saveProfile")}
                                </Button>
                            </Stack>
                        </Stack>
                    </Collapse>
                </SectionBlock>

                <ChangePasswordCard />

                {isSeller && (
                    <SectionBlock
                        title={t("selfAccount.transferTitle")}
                        description={t("selfAccount.transferDesc")}
                    >
                        <TransferInfoManager />
                    </SectionBlock>
                )}
            </Stack>
        </PageContainer>
    );
};

export default SelfAccountPage;
