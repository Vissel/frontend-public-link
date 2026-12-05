import React from "react";
import { Box, ButtonBase, Typography } from "@mui/material";

/**
 * A collapsible section's title row, where the TITLE ITSELF is the control.
 *
 * Previously each section paired a heading with a separate "Expand"/"Collapse"
 * button, which read as two unrelated things and put the action on the wrong
 * side of the heading. This renders one full-width button whose accessible name
 * is the section title (plus an optional count), with a chevron on the right
 * that flips when the section opens.
 *
 * ButtonBase renders a real <button>, so role="button" queries and keyboard
 * activation work; a plain anchor or an onClick Typography would not.
 */
const SectionToggleHeader = ({ title, open, onToggle, meta, sx }) => (
    <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        sx={{
            width: "100%",
            // Touch target: the row is comfortably tappable on a phone even
            // though it is a title, not a toolbar button.
            minHeight: { xs: 44, sm: 40 },
            px: 0.5,
            py: 0.5,
            borderRadius: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 1,
            textAlign: "left",
            "&:hover": { bgcolor: "action.hover" },
            ...sx,
        }}
    >
        <Typography
            variant="subtitle1"
            fontWeight={600}
            sx={{ minWidth: 0, overflowWrap: "anywhere" }}
        >
            {title}
        </Typography>
        <Box
            component="span"
            sx={{ display: "inline-flex", alignItems: "center", gap: 1, flexShrink: 0 }}
        >
            {meta ? (
                <Typography variant="caption" color="text.secondary">
                    {meta}
                </Typography>
            ) : null}
            <Box
                component="span"
                aria-hidden="true"
                sx={{
                    display: "inline-flex",
                    color: "text.secondary",
                    transition: "transform 200ms ease",
                    transform: open ? "rotate(180deg)" : "none",
                }}
            >
                <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <path d="M6 9l6 6 6-6" />
                </svg>
            </Box>
        </Box>
    </ButtonBase>
);

export default SectionToggleHeader;
