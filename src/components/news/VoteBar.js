import React, { useState } from "react";
import { Box } from "@mui/material";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../AuthContext";
import { votePost } from "../../api/newsApi";
import { ArrowDownIcon, ArrowUpIcon } from "./NewsIcons";

/**
 * The Reddit-style reaction pill: up arrow, score, down arrow.
 *
 * Toggle rules mirror the server's VotePlan exactly (same value again
 * clears, opposite flips), so the number updates optimistically on tap and
 * reconciles with the server's tallies when the response lands — the card
 * never waits on the network to feel responsive, and a failure rolls the
 * optimistic value back.
 *
 * A tap without a token is a dead end at the gateway, so anonymous viewers
 * are sent to the login page (with a return path) instead. Guidelines render
 * without this bar; the server refuses their votes too.
 */
const VoteBar = ({ post, onReconcile }) => {
    const { t } = useTranslation();
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate();
    const [local, setLocal] = useState({
        score: post.score,
        myVote: post.myVote ?? null,
    });
    const [pending, setPending] = useState(false);

    const plan = (current, requested) => {
        const old = current ?? 0;
        const target = requested === old ? 0 : requested;
        return {
            myVote: target === 0 ? null : target,
            score: local.score + (target - old),
        };
    };

    const cast = async (requested) => {
        if (!isAuthenticated) {
            navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`);
            return;
        }
        const previous = local;
        const optimistic = plan(local.myVote, requested);
        setLocal(optimistic);
        setPending(true);
        try {
            const { data } = await votePost(post.uuid, requested);
            const settled = {
                score: data?.score ?? optimistic.score,
                myVote: data?.myVote ?? optimistic.myVote,
            };
            setLocal(settled);
            if (onReconcile) {
                onReconcile({ ...post, score: settled.score, myVote: settled.myVote });
            }
        } catch (e) {
            setLocal(previous);
        } finally {
            setPending(false);
        }
    };

    const active = local.myVote;
    const arrowSx = (selected) => ({
        border: "none",
        bg: "transparent",
        cursor: "pointer",
        display: "grid",
        placeItems: "center",
        minWidth: 40,
        minHeight: 40,
        borderRadius: "50%",
        color: selected ? "primary.main" : "text.secondary",
        p: 0.5,
    });

    return (
        <Box
            sx={{
                display: "inline-flex",
                alignItems: "center",
                borderRadius: 999,
                border: "1px solid",
                borderColor: "divider",
                px: 0.5,
            }}
        >
            <Box
                component="button"
                type="button"
                aria-label={t("news.voteUp")}
                aria-pressed={active === 1}
                disabled={pending}
                onClick={(e) => {
                    e.stopPropagation();
                    cast(1);
                }}
                sx={arrowSx(active === 1)}
            >
                <ArrowUpIcon />
            </Box>
            <Box sx={{ fontWeight: 700, fontSize: 14, minWidth: 28, textAlign: "center" }}>
                {local.score}
            </Box>
            <Box
                component="button"
                type="button"
                aria-label={t("news.voteDown")}
                aria-pressed={active === -1}
                disabled={pending}
                onClick={(e) => {
                    e.stopPropagation();
                    cast(-1);
                }}
                sx={{ ...arrowSx(active === -1), color: active === -1 ? "secondary.main" : "text.secondary" }}
            >
                <ArrowDownIcon />
            </Box>
        </Box>
    );
};

export default VoteBar;
