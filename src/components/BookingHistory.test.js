import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import BookingHistory from "./BookingHistory";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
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
});
