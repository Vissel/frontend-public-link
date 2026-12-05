import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Stack,
  Typography,
} from "@mui/material";
import { pubApi } from "../api";
import { buildProductMediaPayload } from "../api/productMediaApi";
import { useAuth } from "../AuthContext";
import ProductForm from "./ProductForm";
import SaleWindowFields from "./SaleWindowFields";
import { useTranslation } from "react-i18next";
import dayjs from "dayjs";
import { groupColor, groupOfProductType, normalizeGroup } from "../util/planGroup";
import {
  clampedDurationHours,
  effectiveLinkExpiry,
  fromInputValue,
  toInputValue,
  validateSaleWindow,
} from "../util/planWindow";

const formatVND = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return "-";
  return num.toLocaleString("en-US");
};

/** Plan dates arrive as "yyyy-MM-dd HH:mm:ss" wall-clock strings. */
const planDateMillis = (value) => {
  if (!value) return null;
  const ms = dayjs(String(value).replace(" ", "T")).valueOf();
  return Number.isFinite(ms) ? ms : null;
};

const formatPlanDate = (value) => {
  const ms = planDateMillis(value);
  return ms == null ? "\u2014" : dayjs(ms).format("DD/MM/YYYY HH:mm");
};

/**
 * Why a row cannot pay for a link right now, mirroring the server's
 * evaluateAssignment order: window first, then quota. The server verdict is
 * still authoritative; this only labels the list so an expired or used-up row
 * never has to be discovered by pressing Next.
 */
const planStatusOf = (plan) => {
  if (!plan) return "INACTIVE";
  if (plan.planState && plan.planState !== "ACTIVE") return "INACTIVE";
  if (plan.extendDays != null || plan.convertsPlanUserCode) return "INACTIVE";
  const now = Date.now();
  const start = planDateMillis(plan.activeDate);
  const end = planDateMillis(plan.endedDate);
  if (start != null && start > now) return "NOT_STARTED";
  if (end == null || end <= now) return "EXPIRED";
  if (Number(plan.remaining) <= 0) return "QUOTA_EXHAUSTED";
  return "USABLE";
};

const PLAN_STATUS_COLOR = {
  USABLE: "success",
  NOT_STARTED: "info",
  "QUOTA_EXHAUSTED": "warning",
  EXPIRED: "default",
  INACTIVE: "default",
};

// Which row to open on when nothing is usable: an exhausted running plan is
// actionable (close a link), an expired one only points at the plan screen.
const PLAN_STATUS_RANK = {
  USABLE: 0,
  "QUOTA_EXHAUSTED": 1,
  NOT_STARTED: 2,
  EXPIRED: 3,
  INACTIVE: 4,
};

/**
 * Seller "Generate Product Link" flow: choose one of the seller's ACTIVE
 * payment plans, pass the quota gate, then fill in the product. The seller
 * cannot create a plan, only consume the ones the admin assigned.
 */
const SellerGenerateForm = ({ open, onClose, onSuccess }) => {
  const { t } = useTranslation();
  const { username, logout } = useAuth();
  const [step, setStep] = useState(1);
  const [plans, setPlans] = useState([]);
  const [selectedPlanCode, setSelectedPlanCode] = useState("");
  const [error, setError] = useState("");
  const [planNotice, setPlanNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loadingPlans, setLoadingPlans] = useState(false);
  const [planGate, setPlanGate] = useState(null);
  // Per product type verdict of the plan gate, asked once when the wizard
  // leaves step 1: step 2 disables the types no running plan can pay for
  // instead of letting the seller fill a calendar the server will refuse.
  const [typeGates, setTypeGates] = useState(null);
  // The sale window the seller picks; defaults to now .. plan end when the
  // quota gate passes. Both are datetime-local strings in browser time.
  const [windowStart, setWindowStart] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const productDataRef = useRef({});
  // The type the product form last reported, so a notice about the type just
  // left is cleared exactly when the seller switches type - not on every
  // keystroke in the product fields.
  const lastProductTypeRef = useRef("STANDARD");

  const selectedPlan = useMemo(
    () => plans.find((plan) => plan.planUserCode === selectedPlanCode) || null,
    [plans, selectedPlanCode]
  );

  const resetForm = useCallback(() => {
    setStep(1);
    setPlans([]);
    setSelectedPlanCode("");
    setError("");
    setPlanNotice("");
    setPlanGate(null);
    setTypeGates(null);
    setWindowStart("");
    setWindowEnd("");
    setSubmitting(false);
    productDataRef.current = {};
    lastProductTypeRef.current = "STANDARD";
  }, []);

  useEffect(() => {
    if (!open) {
      resetForm();
      return;
    }

    const loadPlans = async () => {
      try {
        setLoadingPlans(true);
        const res = await pubApi.get("/api/v1/sellerPlan/myPlans");
        const items = res.data?.items || [];
        setPlans(items);
        // Preselect the row that can actually pay for a link today, and when
        // none can, the one whose message is actionable. The list is ordered by
        // the server, so the first row may well be an expired plan while a
        // running plan sits below it - selecting that expired row made "Next"
        // answer "this plan ended" for no visible reason.
        const preferred = items
          .map((plan) => ({ plan, rank: PLAN_STATUS_RANK[planStatusOf(plan)] ?? 4 }))
          .sort((a, b) => a.rank - b.rank)[0]?.plan;
        setSelectedPlanCode(preferred ? preferred.planUserCode : "");
        if (items.length === 0) {
          setPlanNotice(t("sellerGenerate.noPlan"));
        }
      } catch (err) {
        console.error("Failed to load own payment plans", err);
        setPlans([]);
        setPlanNotice(t("sellerGenerate.noPlan"));
      } finally {
        setLoadingPlans(false);
      }
    };

    loadPlans();
  }, [open, resetForm, t]);

  const handleProductDataChange = (data) => {
    productDataRef.current = data;
    const nextType = data.productType || "STANDARD";
    if (nextType !== lastProductTypeRef.current) {
      lastProductTypeRef.current = nextType;
      // A notice about the type just left must not follow the seller into the
      // type they just picked.
      setPlanNotice("");
      setError("");
    }
  };

  const quotaRunningMessage = () => t("sellerGenerate.quotaRunning", {
    count: selectedPlan?.envQuota ?? 1,
  });

  /**
   * The backend gate is English-only. Its machine-readable reason is the
   * contract the UI translates, while the response's own dates remain the
   * authoritative values. Unknown reasons still fall back to the server text.
   */
  const gateMessage = (gate, productType) => {
    if (!gate || gate.allowed !== false) {
      return "";
    }
    if (gate.reason === "WRONG_GROUP") {
      return t("sellerGenerate.wrongGroup", {
        group: productType
          ? t(`plans.group.${groupOfProductType(productType)}.label`)
          : t("plans.group.PRODUCT.label"),
      });
    }
    if (gate.reason === "QUOTA_EXHAUSTED") {
      return quotaRunningMessage();
    }
    if (gate.reason === "NOT_STARTED") {
      return t("sellerGenerate.notStarted", { date: gate.activeDate || "" });
    }
    if (gate.reason === "EXPIRED") {
      return t("sellerGenerate.expired", { date: gate.endedDate || "" });
    }
    if (gate.reason === "NO_PLAN") {
      return t("sellerGenerate.noPlan");
    }
    return gate.message || t("sellerGenerate.quotaExhausted");
  };

  /**
   * One gate question per group (STANDARD stands for PRODUCT, either booking
   * type for BOOKING). A failed probe leaves every type selectable: the
   * submit-time check and the server still gate the creation itself.
   */
  const probeTypeGates = async () => {
    try {
      const [standardRes, bookingRes] = await Promise.all([
        pubApi.post("/api/v1/sellerPlan/check", null, {
          params: { productType: "STANDARD", planUserCode: selectedPlanCode },
        }),
        pubApi.post("/api/v1/sellerPlan/check", null, {
          params: { productType: "YOGA_BOOKING", planUserCode: selectedPlanCode },
        }),
      ]);
      const entry = (res, type) => {
        const gate = res?.data || {};
        return { allowed: gate.allowed !== false, message: gateMessage(gate, type) };
      };
      return {
        STANDARD: entry(standardRes, "STANDARD"),
        YOGA_BOOKING: entry(bookingRes, "YOGA_BOOKING"),
        BADMINTON_COURT: entry(bookingRes, "BADMINTON_COURT"),
      };
    } catch (err) {
      console.error("Failed to probe the plan gate per product type", err);
      return null;
    }
  };

  const handleNext = async () => {
    setError("");
    setPlanNotice("");

    if (!selectedPlan) {
      setPlanNotice(t("sellerGenerate.noPlan"));
      return;
    }

    try {
      // The verdict is asked about the plan the seller is looking at, so the
      // message and the remaining count belong to that row, not to whichever
      // plan an account-wide gate would have picked.
      const res = await pubApi.post("/api/v1/sellerPlan/check", null, {
        params: { planUserCode: selectedPlanCode },
      });
      const data = res.data || {};
      if (!data.allowed) {
        setPlanNotice(gateMessage(data, null) || t("sellerGenerate.quotaExhausted"));
        return;
      }
      setPlanGate(data);
      // The product type is chosen on the next screen, so ask the gate once
      // per group now: a type no running plan can pay for arrives there
      // already disabled, with the reason written under the toggle.
      setTypeGates(await probeTypeGates());
      // Default window: open now, close when the paid plan ends — the same
      // instant the link used to expire at before the pickers existed.
      const planEndedDate = data.endedDate || selectedPlan?.endedDate;
      setWindowStart(toInputValue(new Date()));
      setWindowEnd(
        toInputValue(effectiveLinkExpiry(selectedPlan?.planDay, planEndedDate))
      );
      setStep(2);
    } catch (err) {
      if (err?.response?.status === 403) {
        logout();
        return;
      }
      console.error("Failed to check quota", err);
      setError(err?.response?.data?.errorMessage || t("sellerGenerate.errors.checkQuota"));
    }
  };

  const handleSubmit = async () => {
    setError("");

    const productType = productDataRef.current?.productType || "STANDARD";
    // Asked before anything is written, so a seller who picked a product plan
    // and is about to create a booking calendar is stopped with an explanation
    // instead of a bare 403 from the environment call.
    try {
      const gate = await pubApi.post("/api/v1/sellerPlan/check", null, {
        params: { productType, planUserCode: selectedPlan?.planUserCode },
      });
      if (gate.data && gate.data.allowed === false) {
        // Shown as an error on THIS step: a refusal the seller cannot see is
        // worse than a refusal, because nothing tells them what to fix.
        setError(gateMessage(gate.data, productType));
        return;
      }
    } catch (err) {
      // A failed pre-check must not block a generation the server still gates.
      console.error("Failed to re-check the plan for this product type", err);
    }

    const windowError = validateSaleWindow(
      windowStart,
      windowEnd,
      planGate?.endedDate || selectedPlan?.endedDate
    );
    if (windowError) {
      setError(
        t(`saleWindow.errors.${windowError.key}`, { planEnd: windowError.planEnd })
      );
      return;
    }

    setSubmitting(true);

    try {
      // Still sent for callers that omit the window; the backend prefers the
      // explicit startAt/endAt below and clamps to the paid plan either way.
      const durationHours = clampedDurationHours(
        selectedPlan?.planDay,
        planGate?.endedDate || selectedPlan?.endedDate
      );
      const sellerRequest = {
        username: (username || "").trim(),
        link: "",
        name: selectedPlan?.displayName || username || "",
        price: {
          durationHours,
          priceAmount: Number(selectedPlan?.fee || 0),
          currency: "VND",
        },
      };

      const generatorResponse = await pubApi.post("/api/generator/generateRequestId", {
        sellerRequest,
        productName: "",
      });

      const generatorData = generatorResponse.data || {};
      const requestUuid = generatorData.requestUuid;

      if (!requestUuid) {
        throw new Error(t("sellerGenerate.errors.generateRequestId"));
      }

      const productData = productDataRef.current;
      const isYoga = productData.productType === "YOGA_BOOKING";
      const isBadminton = productData.productType === "BADMINTON_COURT";
      const hasProductData =
        isYoga ||
        isBadminton ||
        productData.productName ||
        productData.description ||
        productData.quantity ||
        productData.price ||
        (productData.media && productData.media.length > 0);

      const requestBody = {
        requestUuid,
        sellerRequest,
        startAt: fromInputValue(windowStart)?.getTime() ?? null,
        endAt: fromInputValue(windowEnd)?.getTime() ?? null,
        // The plan picked in step 1 pays for this link, and its slot comes
        // back to exactly this plan when the link ends.
        planUserCode: selectedPlan?.planUserCode || null,
      };

      if (hasProductData) {
        // The bytes go to the upload endpoint and the JSON carries references
        // only, so a video no longer makes this request megabytes big.
        const mediaPayload = await buildProductMediaPayload(productData.media || [], requestUuid);

        requestBody.productRequest = {
          productName: productData.productName || "",
          description: productData.description || "",
          totalAmount: productData.quantity ? Number(productData.quantity) : 0,
          price: productData.price ? Number(productData.price) : 0,
          media: mediaPayload,
          productType: productData.productType || "STANDARD",
        };
      }

      const environmentResponse = await pubApi.post(
        "/api/generator/createSaleEnvironment",
        requestBody
      );

      onSuccess?.({
        message: t("sellerGenerate.success"),
        record: environmentResponse.data || {},
      });
      onClose?.();
    } catch (err) {
      if (err?.response?.status === 403) {
        logout();
        return;
      }
      console.error("API Error:", err);
      setError(
        err?.response?.data?.errorMessage ||
        err?.response?.data?.message ||
        t("sellerGenerate.errors.submit")
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={submitting ? undefined : onClose}
      fullWidth
      maxWidth="md"
      PaperProps={{ sx: { borderRadius: 1 } }}
    >
      <DialogTitle>
        {step === 1 ? t("sellerGenerate.titleStep1") : t("sellerGenerate.titleStep2")}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {step === 1 ? (
            <>
              <Typography variant="body2" color="text.secondary">
                {t("sellerGenerate.subtitleStep1")}
              </Typography>
              {error && <Alert severity="error">{error}</Alert>}
              {planNotice && <Alert severity="warning">{planNotice}</Alert>}

              {loadingPlans && (
                <Typography variant="body2" color="text.secondary">
                  {t("common.loading")}
                </Typography>
              )}

              {!loadingPlans && plans.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  {t("sellerGenerate.noPlan")}
                </Typography>
              )}

              <Stack spacing={1}>
                {plans.map((plan) => {
                  const isSelected = plan.planUserCode === selectedPlanCode;
                  const status = planStatusOf(plan);
                  const usable = status === "USABLE";
                  return (
                    <Box
                      key={plan.planUserCode}
                      onClick={() => setSelectedPlanCode(plan.planUserCode)}
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1.5,
                        px: 2,
                        py: 1,
                        cursor: "pointer",
                        borderRadius: 1,
                        border: "1px solid",
                        borderColor: isSelected ? "primary.main" : "divider",
                        bgcolor: isSelected ? "action.selected" : "background.paper",
                        // A row that cannot pay is still readable (dates and
                        // reason matter), just visibly not the active choice.
                        opacity: usable ? 1 : 0.75,
                      }}
                    >
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {formatVND(plan.fee)} VND
                      </Typography>
                      <Divider orientation="vertical" flexItem />
                      <Typography variant="body2" color="text.secondary">
                        {plan.planDay} {t("sellerGenerate.unit.day")}
                      </Typography>
                      <Divider orientation="vertical" flexItem />
                      <Typography variant="body2" color="text.secondary">
                        {t("sellerGenerate.remaining")}: {plan.remaining}
                      </Typography>
                      <Divider orientation="vertical" flexItem />
                      <Typography variant="caption" color="text.secondary">
                        {t("sellerGenerate.validFrom")}: {formatPlanDate(plan.activeDate)}
                      </Typography>
                      <Divider orientation="vertical" flexItem />
                      <Typography variant="caption" color="text.secondary">
                        {t("sellerGenerate.validUntil")}: {formatPlanDate(plan.endedDate)}
                      </Typography>
                      <Divider orientation="vertical" flexItem />
                      {/* Named per plan: a seller holding both kinds can then see
                          which one will actually pay for this link. */}
                      <Chip
                        size="small"
                        variant="outlined"
                        color={groupColor(plan.planGroup)}
                        onClick={() => { }}
                        clickable={false}
                        label={t(`plans.group.${normalizeGroup(plan.planGroup)}.label`)}
                      />
                      {/* Why this row can or cannot pay, in its own words - the
                          dates alone do not separate "expired" from "all
                          links running". */}
                      <Chip
                        size="small"
                        color={PLAN_STATUS_COLOR[status]}
                        onClick={() => { }}
                        clickable={false}
                        label={t(`sellerGenerate.planStatus.${status}`)}
                      />
                    </Box>
                  );
                })}
              </Stack>
            </>
          ) : (
            <>
              {error && <Alert severity="error">{error}</Alert>}
              <SaleWindowFields
                startValue={windowStart}
                endValue={windowEnd}
                onStartChange={setWindowStart}
                onEndChange={setWindowEnd}
                planEndedDate={planGate?.endedDate || selectedPlan?.endedDate}
                disabled={submitting}
              />
              <ProductForm onDataChange={handleProductDataChange} eligibility={typeGates} />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {step === 1 ? (
          <>
            <Button onClick={onClose} disabled={submitting}>
              {t("common.cancel")}
            </Button>
            <Button onClick={handleNext} variant="contained" disabled={submitting || loadingPlans}>
              {t("common.next")}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => setStep(1)} disabled={submitting}>
              {t("common.back")}
            </Button>
            <Button onClick={handleSubmit} variant="contained" disabled={submitting}>
              {t("common.submit")}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default SellerGenerateForm;
