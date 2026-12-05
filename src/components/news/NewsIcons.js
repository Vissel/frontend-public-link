import React from "react";
import { SvgIcon } from "@mui/material";

/**
 * Inline SVG icons for the news surface. The app deliberately has no
 * @mui/icons-material dependency, so every icon is a small SvgIcon with the
 * path inlined (the repo-wide rule).
 */

export const ArrowUpIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M12 4l8 8h-5v8H9v-8H4z" />
    </SvgIcon>
);

export const ArrowDownIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M12 20l-8-8h5V4h6v8h5z" />
    </SvgIcon>
);

export const ChatIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z" />
    </SvgIcon>
);

export const ShareIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M18 16.08c-.76 0-1.44.3-1.96.76L8.91 12.7c.05-.23.09-.46.09-.7s-.04-.47-.09-.7l7.05-4.11c.54.5 1.25.81 2.04.81 1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3c0 .24.04.47.09.7L8.04 9.81C7.5 9.31 6.79 9 6 9c-1.66 0-3 1.34-3 3s1.34 3 3 3c.79 0 1.5-.31 2.04-.81l7.12-4.16c-.05.21-.08.43-.08.65 0 1.61 1.31 2.92 2.92 2.92s2.92-1.31 2.92-2.92-1.31-2.92-2.92-2.92z" />
    </SvgIcon>
);

export const CloseIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </SvgIcon>
);

export const ChevronLeftIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L8.83 12z" />
    </SvgIcon>
);

export const ChevronRightIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
    </SvgIcon>
);

export const AddImageIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5l3.5-4.5z" />
    </SvgIcon>
);

export const MoreIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" />
    </SvgIcon>
);

export const FileIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z" />
    </SvgIcon>
);

export const VideoIcon = (props) => (
    <SvgIcon viewBox="0 0 24 24" {...props}>
        <path d="M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z" />
    </SvgIcon>
);
