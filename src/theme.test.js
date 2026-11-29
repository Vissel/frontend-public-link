import { fireEvent, render, screen } from "@testing-library/react";
import { Chip, ThemeProvider } from "@mui/material";
import theme from "./theme";

/**
 * MUI 7 calls a chip's onClick unconditionally when it is tapped
 * (`handlers.onClick?.(event); onClick(event)`), so a decorative chip without a
 * handler throws "onClick is not a function". On a phone that is the first tap
 * on any status chip. The theme disarms it with a no-op default.
 *
 * React 19 does not rethrow an error raised inside an event handler: it reports
 * it through a cancelable window "error" event and then console.error, so
 * `expect(...).not.toThrow()` would pass either way. These tests collect the
 * window events instead, and the second one proves the collector actually fires
 * by rendering the same chip without the theme.
 */
const collectErrors = () => {
    const errors = [];
    const onError = (event) => {
        errors.push(event.message || String(event.error || event));
    };
    window.addEventListener("error", onError);
    return {
        errors,
        stop: () => window.removeEventListener("error", onError),
    };
};

describe("theme mobile guardrails", () => {
    it("lets a decorative chip be tapped without throwing", () => {
        const collector = collectErrors();

        render(
            <ThemeProvider theme={theme}>
                <Chip data-testid="chip" size="small" color="success" label="Active" />
            </ThemeProvider>
        );

        fireEvent.click(screen.getByTestId("chip"));

        collector.stop();

        expect(collector.errors).toEqual([]);
        // The no-op handler must not turn a label into a button.
        expect(screen.getByTestId("chip")).not.toHaveClass("MuiChip-clickable");
    });

    it("proves the collector catches the unguarded chip", () => {
        const collector = collectErrors();
        const noise = jest.spyOn(console, "error").mockImplementation(() => { });

        render(<Chip data-testid="raw" size="small" color="success" label="Active" />);

        fireEvent.click(screen.getByTestId("raw"));

        noise.mockRestore();
        collector.stop();

        expect(collector.errors.join("\n")).toMatch(/onClick is not a function/);
    });
});
