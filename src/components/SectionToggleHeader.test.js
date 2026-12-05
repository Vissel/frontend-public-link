import { fireEvent, render, screen } from "@testing-library/react";
import SectionToggleHeader from "./SectionToggleHeader";

/**
 * The collapsible sections are opened by clicking their own title, so the
 * title must be a real button (role + aria-expanded) rather than a heading with
 * a separate action beside it.
 */
describe("SectionToggleHeader", () => {
    it("is a button named after its title and reports the open state", () => {
        const onToggle = jest.fn();
        render(<SectionToggleHeader title="Booking list" open={false} onToggle={onToggle} />);

        const header = screen.getByRole("button", { name: "Booking list" });
        expect(header).toHaveAttribute("aria-expanded", "false");

        fireEvent.click(header);
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it("shows the count beside the title without renaming the control", () => {
        render(<SectionToggleHeader title="Booking list" open onToggle={jest.fn()} meta="3 groups" />);

        expect(screen.getByRole("button", { name: /Booking list/ })).toHaveAttribute(
            "aria-expanded",
            "true"
        );
        expect(screen.getByText("3 groups")).toBeInTheDocument();
    });
});
