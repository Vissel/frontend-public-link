import React from "react";
import { SvgIcon } from "@mui/material";

/**
 * Chevron drawn inline because the app carries no icon package. It flips when
 * the collapsible section it belongs to is open, so the heading alone already
 * says whether there is more below it.
 */
const ExpandChevron = ({ expanded }) => (
    <SvgIcon
        viewBox="0 0 24 24"
        aria-hidden="true"
        sx={{
            flexShrink: 0,
            color: "text.secondary",
            transition: "transform 180ms ease",
            transform: expanded ? "rotate(180deg)" : "none",
        }}
    >
        <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </SvgIcon>
);

export default ExpandChevron;
