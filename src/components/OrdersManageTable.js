import React, { useRef, useState } from "react";
import {
    IconButton,
    Stack,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
    Chip,
} from "@mui/material";
import { useTranslation } from "react-i18next";
import { pubApi } from "../api/index";

/**
 * Seller order management table (delivered / paid toggles plus the inline
 * seller note) shared by the sale page and the admin environment detail page.
 * The order endpoints authorise by order id behind the gateway JWT, so both
 * managing roles save through the same calls.
 */
const OrdersManageTable = ({ orders, token, onRefresh }) => {
    const { t } = useTranslation();
    const [editingNoteOrderId, setEditingNoteOrderId] = useState(null);
    const [draftNote, setDraftNote] = useState("");
    const noteInputRef = useRef(null);

    const handleToggleDelivered = async (order) => {
        try {
            await pubApi.post("/api/v1/seller/order/delivery", {
                orderId: order.orderId,
                token,
                delivered: !order.delivered,
            });
            await onRefresh?.();
        } catch (err) {
            console.error("Toggle delivered failed:", err);
        }
    };

    const handleToggleGetMoney = async (order) => {
        try {
            await pubApi.post("/api/v1/seller/order/getmoney", {
                orderId: order.orderId,
                token,
                getMoney: !order.getMoney,
            });
            await onRefresh?.();
        } catch (err) {
            console.error("Toggle getMoney failed:", err);
        }
    };

    const handleSaveSellerNote = async (order) => {
        try {
            await pubApi.post("/api/v1/seller/order/note", {
                orderId: order.orderId,
                token,
                sellerNote: draftNote,
            });
            setEditingNoteOrderId(null);
            setDraftNote("");
            await onRefresh?.();
        } catch (err) {
            console.error("Save seller note failed:", err);
        }
    };

    const handleStartEditNote = (order) => {
        setEditingNoteOrderId(order.orderId);
        setDraftNote(order.sellerNote || "");
    };

    const handleCancelEditNote = () => {
        setEditingNoteOrderId(null);
        setDraftNote("");
    };

    return (
        <TableContainer>
            {/* Seven columns cannot share a phone's width: the
                table keeps a readable minimum and the container
                swipes sideways instead of crushing every cell. */}
            <Table size="small" sx={{ minWidth: 840 }}>
                <TableHead>
                    <TableRow>
                        <TableCell>{t("publink.time")}</TableCell>
                        <TableCell>{t("publink.buyer")}</TableCell>
                        <TableCell>{t("publink.amount")}</TableCell>
                        <TableCell>{t("publink.note")}</TableCell>
                        <TableCell>{t("publink.delivered")}</TableCell>
                        <TableCell>{t("publink.paid")}</TableCell>
                        <TableCell>{t("publink.sellerNote")}</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {(orders || []).map((order) => (
                        <TableRow key={order.orderId} hover>
                            <TableCell>{order.orderedTime || "—"}</TableCell>
                            <TableCell>{order.buyer || "—"}</TableCell>
                            <TableCell>
                                {order.amount} {order.unit || ""}
                            </TableCell>
                            <TableCell>{order.note || "—"}</TableCell>
                            <TableCell>
                                <Chip
                                    label={order.delivered ? t("common.yes") : t("common.no")}
                                    color={order.delivered ? "success" : "default"}
                                    size="small"
                                    clickable
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleDelivered(order);
                                    }}
                                />
                            </TableCell>
                            <TableCell>
                                <Chip
                                    label={order.getMoney ? t("common.yes") : t("common.no")}
                                    color={order.getMoney ? "success" : "default"}
                                    size="small"
                                    clickable
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleToggleGetMoney(order);
                                    }}
                                />
                            </TableCell>
                            <TableCell
                                onClick={(e) => e.stopPropagation()}
                                sx={{ minWidth: 120 }}
                            >
                                {editingNoteOrderId === order.orderId ? (
                                    <Stack direction="row" spacing={0.5} alignItems="center">
                                        <TextField
                                            inputRef={noteInputRef}
                                            size="small"
                                            value={draftNote}
                                            onChange={(e) => setDraftNote(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                    e.preventDefault();
                                                    handleSaveSellerNote(order);
                                                } else if (e.key === "Escape") {
                                                    handleCancelEditNote();
                                                }
                                            }}
                                            onBlur={() => {
                                                setTimeout(() => {
                                                    if (editingNoteOrderId === order.orderId) {
                                                        handleSaveSellerNote(order);
                                                    }
                                                }, 150);
                                            }}
                                            sx={{
                                                "& .MuiInputBase-input": { py: 0.5, fontSize: "0.8rem" },
                                                "& .MuiOutlinedInput-root": { "& fieldset": { borderColor: "divider" } },
                                            }}
                                            inputProps={{ maxLength: 200 }}
                                        />
                                        <IconButton
                                            size="small"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleSaveSellerNote(order);
                                            }}
                                            sx={{ p: 0.5 }}
                                            title="Save note"
                                        >
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>
                                        </IconButton>
                                    </Stack>
                                ) : (
                                    <Stack direction="row" spacing={0.5} alignItems="center">
                                        <Typography variant="body2" sx={{ fontSize: "0.8rem" }}>
                                            {order.sellerNote || "\u2014"}
                                        </Typography>
                                        <IconButton
                                            size="small"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleStartEditNote(order);
                                            }}
                                            sx={{ p: 0.5 }}
                                            title="Edit note"
                                        >
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                                        </IconButton>
                                    </Stack>
                                )}
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </TableContainer>
    );
};

export default OrdersManageTable;
