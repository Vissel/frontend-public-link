import React, { useEffect, useRef, useState } from "react";
import {
    Stack,
    TextField,
    ToggleButton,
    ToggleButtonGroup,
    Typography,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import ProductMediaEditor from "./ProductMediaEditor";
import {
    groupColor,
    groupOfProductType,
} from "../util/planGroup";

/** Fixed order of the link types, shared by the toggle and the fallback pick. */
const TYPE_ORDER = ["STANDARD", "YOGA_BOOKING", "BADMINTON_COURT"];
const TYPE_LABEL_KEY = {
    STANDARD: "productForm.typeStandard",
    YOGA_BOOKING: "productForm.typeYoga",
    BADMINTON_COURT: "productForm.typeBadminton",
};
/** A plan only pays for links of its own group, so a type belongs to one. */
const groupOfType = (type) => groupOfProductType(type);

/**
 * `eligibility` is an optional map of productType -> { allowed, message } from
 * the plan gate. Without it every type stays selectable, which is what callers
 * that never ask the gate (the admin wizard) need.
 */
const ProductForm = ({ initialData = {}, onDataChange, eligibility = null }) => {
    const { t } = useTranslation();
    const [form, setForm] = useState({
        productName: initialData.productName || "",
        description: initialData.description || "",
        quantity: initialData.quantity || "",
        price: initialData.price || "",
        productType: initialData.productType || "STANDARD",
    });
    const isYoga = form.productType === "YOGA_BOOKING";
    const isBadminton = form.productType === "BADMINTON_COURT";
    const isBookingType = isYoga || isBadminton;

    const [media, setMedia] = useState([]);
    const [priceDisplay, setPriceDisplay] = useState(
        initialData.price
            ? Number(initialData.price).toLocaleString("en-US")
            : ""
    );
    const priceInputRef = useRef(null);

    const formatVND = (value) => {
        if (value === "" || value === undefined || value === null) return "";
        const num = Number(value);
        if (Number.isNaN(num)) return "";
        return num.toLocaleString("en-US");
    };

    useEffect(() => {
        onDataChange?.({ ...form, media });
    }, [form, media, onDataChange]);

    const handleFieldChange = (name, value) => {
        setForm((prev) => ({ ...prev, [name]: value }));
    };

    /** Unknown or absent gate answers read as selectable. */
    const typeGate = (type) => eligibility?.[type] || { allowed: true, message: "" };

    // A disabled toggle must never hold the selection: if the type the form
    // opened with is one the seller's plan cannot pay for, move to the first
    // type it can pay for instead of submitting something already refused.
    useEffect(() => {
        if (!eligibility || typeGate(form.productType).allowed) {
            return;
        }
        const fallback = TYPE_ORDER.find((type) => typeGate(type).allowed);
        if (fallback) {
            handleFieldChange("productType", fallback);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [eligibility, form.productType]);

    // One line per distinct reason, so two blocked booking types do not repeat
    // the same sentence twice under the toggle.
    const blockedNotes = [];
    if (eligibility) {
        TYPE_ORDER.forEach((type) => {
            const gate = typeGate(type);
            if (!gate.allowed && gate.message && !blockedNotes.includes(gate.message)) {
                blockedNotes.push(gate.message);
            }
        });
    }

    const handlePriceFocus = () => {
        setPriceDisplay(String(form.price || ""));
    };

    const handlePriceBlur = () => {
        setPriceDisplay(formatVND(form.price));
    };

    const handlePriceChange = (e) => {
        const raw = e.target.value.replace(/,/g, "");
        const num = raw === "" ? "" : Number(raw);
        if (raw !== "" && Number.isNaN(Number(raw))) return;
        setPriceDisplay(raw);
        handleFieldChange("price", num);
    };

    return (
        <Stack spacing={2.5}>
            <Typography variant="subtitle1" fontWeight={600}>
                {t("productForm.title")}
            </Typography>
            <Typography variant="body2" color="text.secondary">
                {t("productForm.subtitle")}
            </Typography>

            <Stack spacing={1}>
                <Typography variant="subtitle2">
                    {t("productForm.typeLabel")}
                </Typography>
                <ToggleButtonGroup
                    value={form.productType}
                    exclusive
                    size="small"
                    sx={{ maxWidth: "100%", overflowX: "auto", flexWrap: "nowrap" }}
                    onChange={(_event, next) => {
                        if (next) handleFieldChange("productType", next);
                    }}
                >
                    {TYPE_ORDER.map((type) => (
                        // Coloured by the group that pays for it and disabled
                        // when no running plan of that group can: the toggle
                        // itself then carries the answer the gate gave.
                        <ToggleButton
                            key={type}
                            value={type}
                            color={groupColor(groupOfType(type))}
                            disabled={!typeGate(type).allowed}
                        >
                            {t(TYPE_LABEL_KEY[type])}
                        </ToggleButton>
                    ))}
                </ToggleButtonGroup>
                <Typography variant="caption" color="text.secondary">
                    {isBadminton
                        ? t("productForm.typeBadmintonHint")
                        : isYoga
                            ? t("productForm.typeYogaHint")
                            : t("productForm.typeStandardHint")}
                </Typography>
                {blockedNotes.map((note) => (
                    <Typography key={note} variant="caption" color="error.main">
                        {note}
                    </Typography>
                ))}
            </Stack>

            <TextField
                label={t("productForm.productName")}
                name="productName"
                value={form.productName}
                onChange={(e) => handleFieldChange("productName", e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                slotProps={{ htmlInput: { enterKeyHint: "next" } }}
                fullWidth
            />

            <TextField
                label={t("productForm.description")}
                name="description"
                value={form.description}
                onChange={(e) => handleFieldChange("description", e.target.value)}
                multiline
                rows={4}
                slotProps={{ htmlInput: { enterKeyHint: "next" } }}
                fullWidth
            />

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                {!isBookingType && (
                    <TextField
                        label={t("productForm.quantity")}
                        name="quantity"
                        type="number"
                        inputProps={{ min: 0, inputMode: "numeric", enterKeyHint: "next" }}
                        value={form.quantity}
                        onChange={(e) => handleFieldChange("quantity", e.target.value)}
                        fullWidth
                    />
                )}
                {!isBadminton && (
                    <TextField
                        label={isYoga ? t("productForm.dropInPrice") : t("productForm.priceForOne")}
                        name="price"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        inputRef={priceInputRef}
                        value={priceDisplay}
                        onFocus={handlePriceFocus}
                        onBlur={handlePriceBlur}
                        onChange={handlePriceChange}
                        fullWidth
                    />
                )}
                {isBadminton && (
                    <Typography variant="caption" color="text.secondary">
                        {t("productForm.badmintonPriceHint")}
                    </Typography>
                )}
            </Stack>

            <ProductMediaEditor value={media} onChange={setMedia} />
        </Stack>
    );
};

export default ProductForm;
