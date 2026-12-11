import { fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import BookingHistory from "./BookingHistory";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
    __esModule: true,
    useNavigate: () => mockNavigate,
}));

const record = (overrides = {}) => ({
    kind: "YOGA",
    recordId: 1,
    bookedAt: "2026-11-26T05:09:58",
    productName: "yoga shin",
    itemTitle: "Evening flow",
    coach: "Coach An",
    serviceDate: "2026-12-01",
    startTime: "18:00",
    endTime: "19:00",
    quantity: 1,
    status: "CONFIRMED",
    paid: true,
    ...overrides,
});

const stubHistory = (payload) => {
    pubApi.post.mockImplementation((url) => {
        if (url === "/api/v1/bookings/history") return Promise.resolve({ data: payload });
        return Promise.resolve({ data: {} });
    });
};

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    jest.clearAllMocks();
});

describe("BookingHistory", () => {
    it("renders inside the shared bordered card while still collapsed", () => {
        stubHistory({ records: [record()], total: 1, hasMore: false });

        render(<BookingHistory />);

        // The card is what gives this section the same white surface and 1px
        // divider border as every other table on the page. It must be there
        // before expanding too - the toggle bar is the card's header, not a
        // strip floating on the page background.
        const card = screen.getByTestId("booking-history-card");
        expect(card).toHaveClass("MuiPaper-root");
        expect(within(card).getByRole("button", { name: /Booking history/ }))
            .toHaveAttribute("aria-expanded", "false");
        expect(within(card).queryByRole("table")).not.toBeInTheDocument();
    });

    it("uses the section title as the toggle and stays closed until tapped", () => {
        stubHistory({ records: [record()], total: 1, hasMore: false });

        render(<BookingHistory />);

        const toggle = screen.getByRole("button", { name: /Booking history/ });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByText("Evening flow")).not.toBeInTheDocument();
        expect(pubApi.post).not.toHaveBeenCalled();
    });

    it("loads the history on expand and shows the rows plus the record total", async () => {
        stubHistory({
            records: [record(), record({ recordId: 2, kind: "BADMINTON", itemTitle: "Court 3" })],
            total: 2,
            hasMore: false,
        });

        render(<BookingHistory />);
        fireEvent.click(screen.getByRole("button", { name: /Booking history/ }));

        expect(await screen.findByText("Evening flow")).toBeInTheDocument();
        expect(screen.getByText("Court 3")).toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledWith("/api/v1/bookings/history", { page: 1, size: 30 });
        expect(screen.getByRole("button", { name: /Booking history/ }))
            .toHaveAttribute("aria-expanded", "true");
        expect(await screen.findByText("2 record(s)")).toBeInTheDocument();
    });

    it("collapses again without refetching", async () => {
        stubHistory({ records: [record()], total: 1, hasMore: false });

        render(<BookingHistory />);
        fireEvent.click(screen.getByRole("button", { name: /Booking history/ }));
        await screen.findByText("Evening flow");

        fireEvent.click(screen.getByRole("button", { name: /Booking history/ }));

        expect(screen.queryByText("Evening flow")).not.toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledTimes(1);
    });

    it("links the whole row to the environment's public link page", async () => {
        stubHistory({
            records: [record({ publicLink: "JWT-TOKEN" }), record({ recordId: 2, itemTitle: "Court 3" })],
            total: 2,
            hasMore: false,
        });

        render(<BookingHistory />);
        fireEvent.click(screen.getByRole("button", { name: /Booking history/ }));

        const linkedRow = await screen.findByRole("row", { name: /Evening flow/ });
        const unlinkedRow = screen.getByRole("row", { name: /Court 3/ });

        // A click on any cell inside a linked row bubbles up and navigates.
        fireEvent.click(screen.getByText("Evening flow"));
        expect(mockNavigate).toHaveBeenCalledWith(`/publink?token=${encodeURIComponent("JWT-TOKEN")}`);

        // A row without a link is inert: click does nothing, cursor stays default.
        fireEvent.click(screen.getByText("Court 3"));
        expect(mockNavigate).toHaveBeenCalledTimes(1);
        expect(window.getComputedStyle(linkedRow).cursor).toBe("pointer");
        expect(window.getComputedStyle(unlinkedRow).cursor).not.toBe("pointer");
    });

    it("starts open and loads at once when a deep link asked for it", async () => {
        stubHistory({ records: [record()], total: 1, hasMore: false });

        render(<BookingHistory initialOpen />);

        // No click: the Manage page deep link already expanded this section.
        expect(await screen.findByText("Evening flow")).toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledWith("/api/v1/bookings/history", { page: 1, size: 30 });
    });

    it("offers a Manage button that opens this section on the Manage page", () => {
        stubHistory({ records: [record()], total: 1, hasMore: false });

        render(<BookingHistory manageHref="/manage?expand=history" />);
        fireEvent.click(screen.getByRole("button", { name: "Manage" }));

        expect(mockNavigate).toHaveBeenCalledWith("/manage?expand=history");
    });
});
