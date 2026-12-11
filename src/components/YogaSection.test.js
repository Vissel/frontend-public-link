import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import { pubApi } from "../api";
import { useAuth } from "../AuthContext";
import YogaSection from "./YogaSection";
import PickerProvider from "./PickerProvider";
import { isoWeekday, todayIso, addDays, displayDate } from "../util/yoga";

jest.mock("../api", () => ({
    __esModule: true,
    default: { get: jest.fn(), post: jest.fn() },
    pubApi: { get: jest.fn(), post: jest.fn() },
}));

jest.mock("../AuthContext", () => ({
    useAuth: jest.fn(),
}));

// The transfer card imports RouterLink for its seller-only account picker.
// The router itself is irrelevant here (and its v7 entry needs a TextEncoder
// jsdom does not provide), so the link is replaced with a plain anchor.
jest.mock("react-router-dom", () => ({
    __esModule: true,
    Link: ({ children, ...props }) => <a {...props}>{children}</a>,
}));

/**
 * The grid used to open centred on the current hour, so a visitor whose classes
 * sit at 15:00 landed on empty rows and had to scroll to discover them. These
 * tests pin the rule that the viewport opens on the hours holding classes, that
 * seven hour rows are visible, and that a counts refresh never yanks the
 * viewport away from what the visitor is reading.
 */

const ROW_HEIGHT = 64;
const VISIBLE_HOURS = 7;

const occurrence = (overrides = {}) => ({
    classCode: "c-ball",
    date: todayIso(),
    dayOfWeek: isoWeekday(todayIso()),
    startTime: "15:00",
    endTime: "16:00",
    title: "Ball",
    coach: "Shin",
    capacity: 20,
    booked: 0,
    remaining: 20,
    past: false,
    ...overrides,
});

const scrollCalls = [];
const originalScrollTo = Element.prototype.scrollTo;

const stubCalendar = (items, buyerPlan = null, sellerView = false) => {
    pubApi.post.mockImplementation((url) => {
        if (url.endsWith("/calendar")) {
            return Promise.resolve({ data: { items, sellerView, buyerPlan } });
        }
        if (url.endsWith("/classes")) {
            return Promise.resolve({ data: { items: [] } });
        }
        return Promise.resolve({ data: { data: {} } });
    });
    pubApi.get.mockResolvedValue({ data: [] });
};

const gridContainer = () => screen.getByTestId("yoga-grid");

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    scrollCalls.length = 0;
    Element.prototype.scrollTo = function scrollTo(options) {
        scrollCalls.push({ element: this, options });
    };
    jest.clearAllMocks();
    useAuth.mockReturnValue({ isAuthenticated: false });
});

afterEach(() => {
    Element.prototype.scrollTo = originalScrollTo;
});

describe("YogaSection calendar viewport", () => {
    it("opens on the hour holding the next class, one row of context above", async () => {
        stubCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await screen.findByText("Ball");

        const opening = scrollCalls.find((call) => call.element === gridContainer());
        expect(opening).toBeTruthy();
        expect(opening.options.top).toBe((15 - 1) * ROW_HEIGHT);
        expect(opening.options.behavior).toBe("auto");
    });

    it("shows seven hour rows in the viewport", async () => {
        stubCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await screen.findByText("Ball");

        expect(window.getComputedStyle(gridContainer()).height)
            .toBe(`${56 + VISIBLE_HOURS * ROW_HEIGHT}px`);
    });

    it("falls back to the current hour when the week holds no classes", async () => {
        stubCalendar([]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await waitFor(() => expect(scrollCalls.length).toBeGreaterThan(0));

        const expectedRow = Math.max(0, Math.min(24 - VISIBLE_HOURS, new Date().getHours() - 1));
        expect(scrollCalls[0].options.top).toBe(expectedRow * ROW_HEIGHT);
        expect(screen.getByText("No classes in this week yet.")).toBeInTheDocument();
    });

    it("jumps smoothly to the class from the week strip", async () => {
        stubCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await screen.findByText("Ball");
        scrollCalls.length = 0;

        fireEvent.click(screen.getByRole("button", { name: "Go to this class" }));

        expect(scrollCalls).toHaveLength(1);
        expect(scrollCalls[0].options).toEqual({ top: (15 - 1) * ROW_HEIGHT, behavior: "smooth" });
    });

    it("does not re-focus the viewport when counts refresh in the same week", async () => {
        stubCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await screen.findByText("Ball");
        const openingCalls = scrollCalls.length;

        fireEvent.click(screen.getByText("Ball"));
        fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: "Walk In" } });
        fireEvent.click(screen.getByRole("button", { name: "Book" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/book"),
            expect.objectContaining({ buyerName: "Walk In" })
        ));
        await waitFor(() => expect(screen.queryByRole("button", { name: "Book" })).toBeNull());

        expect(scrollCalls.length).toBe(openingCalls);
    });

    it("keeps an already-started class closed even when its timestamp is unparseable", async () => {
        // Regression: the server used to emit "...+07:00[Asia/Ho_Chi_Minh]",
        // which JS Date cannot parse. The comparison against NaN was silently
        // false, so yesterday's classes stayed blue and bookable all day.
        stubCalendar([
            occurrence({
                date: addDays(todayIso(), -1),
                past: true,
                startsAt: `${addDays(todayIso(), -1)}T06:00+07:00[Asia/Ho_Chi_Minh]`,
            }),
        ]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        fireEvent.click(await screen.findByText("Ball"));

        // A past occurrence must not open the booking dialog at all.
        expect(screen.queryByRole("button", { name: "Book" })).toBeNull();
        expect(screen.queryByLabelText(/Your name/)).toBeNull();
    });

    it("stops at the sale end instead of walking into weeks the server clips", async () => {
        // The rolling window starts three days before today, so a sale that
        // ended four days ago leaves only weeks the calendar can never fill.
        const saleEnd = addDays(todayIso(), -4);
        stubCalendar([]);
        render(<PickerProvider><YogaSection token="t" saleEndedAt={`${saleEnd} 23:38:00`} /></PickerProvider>);

        expect(await screen.findByText(
            `This sale ended on ${displayDate(saleEnd)}.`
        )).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Next week" })).toBeDisabled();
        expect(screen.queryByRole("button", { name: "See next week" })).not.toBeInTheDocument();
    });
});

describe("YogaSection copy week to next week", () => {
    it("asks the page to extend the sale to the next week for all classes", async () => {
        const onCopyWeekToNextWeek = jest.fn();
        const today = todayIso();
        stubCalendar([occurrence()], null, true);
        render(
            <PickerProvider>
                <YogaSection
                    token="t"
                    saleEndedAt={`${today} 23:38:00`}
                    onCopyWeekToNextWeek={onCopyWeekToNextWeek}
                />
            </PickerProvider>
        );

        fireEvent.click(await screen.findByRole("button", { name: "Copy this week to next week" }));

        expect(onCopyWeekToNextWeek).toHaveBeenCalledWith({
            endAt: `${addDays(today, 10)}T23:59`,
            sourceStart: addDays(today, -3),
            sourceEnd: addDays(today, 3),
            targetStart: addDays(today, 4),
            targetEnd: addDays(today, 10),
            classCount: 1,
        });
    });

    it("stays available once the sale covers next week, without shortening it", async () => {
        const onCopyWeekToNextWeek = jest.fn();
        const today = todayIso();
        stubCalendar([occurrence()], null, true);
        render(
            <PickerProvider>
                <YogaSection
                    token="t"
                    saleEndedAt={`${addDays(today, 30)} 23:38:00`}
                    onCopyWeekToNextWeek={onCopyWeekToNextWeek}
                />
            </PickerProvider>
        );

        fireEvent.click(await screen.findByRole("button", { name: "Copy this week to next week" }));

        // The target week is already inside the sale: no new end is proposed,
        // so the confirmation step keeps the current one instead of shortening.
        expect(onCopyWeekToNextWeek).toHaveBeenCalledWith({
            endAt: "",
            sourceStart: addDays(today, -3),
            sourceEnd: addDays(today, 3),
            targetStart: addDays(today, 4),
            targetEnd: addDays(today, 10),
            classCount: 1,
        });
    });

    it("jumps to the week that was just made bookable", async () => {
        const today = todayIso();
        const targetStart = addDays(today, 4);
        stubCalendar([occurrence()], null, true);
        const { rerender } = render(
            <PickerProvider>
                <YogaSection token="t" saleEndedAt={`${today} 23:38:00`} focusWeekStart="" />
            </PickerProvider>
        );
        await screen.findByText("Ball");

        rerender(
            <PickerProvider>
                <YogaSection
                    token="t"
                    saleEndedAt={`${addDays(today, 10)} 23:59:00`}
                    focusWeekStart={targetStart}
                />
            </PickerProvider>
        );

        await waitFor(() => {
            const calendarCalls = pubApi.post.mock.calls.filter(([url]) => url.endsWith("/calendar"));
            expect(calendarCalls[calendarCalls.length - 1][1].weekStart).toBe(targetStart);
        });
    });
});

describe("YogaSection date package countdown", () => {
    it("shows remaining days and the inclusive end date without relying on bookings", async () => {
        stubCalendar([occurrence()], {
            quotaType: "DAYS",
            totalDays: 7,
            usedDays: 2,
            usedBookings: 0,
            remainingDays: 5,
            validUntil: "2026-12-04",
            expired: false,
        });
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        expect(await screen.findByText(
            "Your plan: 5/7 days left, valid until 04/12/2026."
        )).toBeInTheDocument();
    });

    it("shows an explicit expired message after the last valid day", async () => {
        stubCalendar([occurrence()], {
            quotaType: "DAYS",
            totalDays: 7,
            usedDays: 7,
            usedBookings: 0,
            remainingDays: 0,
            validUntil: "2026-12-04",
            expired: true,
        });
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        expect(await screen.findByText(
            "Your date package expired on 04/12/2026."
        )).toBeInTheDocument();
    });
});

/**
 * Copying a class duplicates its schedule info onto the seller's chosen dates.
 * The name and coach have to be visible and editable in the dialog, because two
 * classes may now share one time frame and the coach is what tells them apart.
 */
describe("YogaSection copy class", () => {
    const stubSellerCalendar = (items) => {
        pubApi.post.mockImplementation((url) => {
            if (url.endsWith("/calendar")) {
                return Promise.resolve({ data: { items, sellerView: true } });
            }
            if (url.endsWith("/classes")) {
                return Promise.resolve({ data: { items: [] } });
            }
            return Promise.resolve({ data: { data: { created: [{}], failed: [] } } });
        });
        pubApi.get.mockResolvedValue({ data: [] });
    };

    const openCopyDialog = async () => {
        fireEvent.contextMenu(await screen.findByText("Ball"));
        fireEvent.click(await screen.findByRole("menuitem", { name: "Copy class" }));
        return screen.findByLabelText(/^Title/);
    };

    it("sends the edited class name and coach with the targets", async () => {
        stubSellerCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        const titleField = await openCopyDialog();
        // pre-filled from the source class, so the seller can keep or change
        expect(titleField).toHaveValue("Ball");
        expect(screen.getByLabelText(/^Coach/)).toHaveValue("Shin");

        fireEvent.change(titleField, { target: { value: "Ball B" } });
        fireEvent.change(screen.getByLabelText(/^Coach/), { target: { value: "Ben" } });
        fireEvent.change(screen.getByLabelText("Date"), { target: { value: "02/01/2030" } });
        fireEvent.click(screen.getByRole("button", { name: "Copy class" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/class/copy"),
            expect.objectContaining({
                classCode: "c-ball",
                title: "Ball B",
                coach: "Ben",
                // the picker hands the backend a plain yyyy-MM-dd date whatever
                // order the visitor typed it in
                targets: [expect.objectContaining({
                    date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
                    startTime: "15:00",
                    endTime: "16:00",
                })],
            })
        ));
    });

    it("refuses to copy without a class name", async () => {
        stubSellerCalendar([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        const titleField = await openCopyDialog();
        fireEvent.change(titleField, { target: { value: "" } });
        fireEvent.change(screen.getByLabelText("Date"), { target: { value: "02/01/2030" } });
        fireEvent.click(screen.getByRole("button", { name: "Copy class" }));

        await screen.findByText("Class title is required.");
        expect(pubApi.post).not.toHaveBeenCalledWith(
            expect.stringContaining("/class/copy"), expect.anything());
    });
});

describe("YogaSection range filter defaults", () => {
    it("does not fetch the range while collapsed, loads it on expand", async () => {
        stubCalendar([occurrence()], null, true);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await screen.findByText("Ball");
        // Collapsed by default: no /classes request until the section is opened.
        const collapsedCalls = pubApi.post.mock.calls.filter(([url]) => url.endsWith("/yoga/classes"));
        expect(collapsedCalls.length).toBe(0);

        // The section title itself is the toggle: no separate Expand button.
        fireEvent.click(screen.getByRole("button", { name: "Classes in range" }));
        await waitFor(() => {
            const calls = pubApi.post.mock.calls.filter(([url]) => url.endsWith("/yoga/classes"));
            expect(calls.length).toBeGreaterThan(0);
        });
    });
});

describe("YogaSection buyer list", () => {
    // The admin console forces the seller side of the calendar on, so the buyer
    // list has to load through the public occurrence endpoint: the server
    // accepts an admin caller there and answers with the same rows the owner
    // gets.
    const stubWithAttendees = (items) => {
        pubApi.post.mockImplementation((url) => {
            if (url.endsWith("/calendar")) {
                return Promise.resolve({ data: { items, sellerView: false } });
            }
            if (url.endsWith("/classes")) {
                return Promise.resolve({ data: { items: [] } });
            }
            if (url.endsWith("/attendees")) {
                return Promise.resolve({
                    data: [{
                        bookingCode: "b-1",
                        buyerName: "Mua",
                        buyerUsername: "mua01",
                        paymentMode: "PAY_AS_YOU_GO",
                        paid: false,
                        attended: false,
                    }],
                });
            }
            return Promise.resolve({ data: { data: {} } });
        });
        pubApi.get.mockResolvedValue({ data: [] });
    };

    it("lists the buyers of a class opened from the admin console", async () => {
        stubWithAttendees([occurrence()]);
        render(<PickerProvider><YogaSection token="t" adminMode /></PickerProvider>);

        const [cell] = await screen.findAllByText("Ball");
        fireEvent.click(cell);

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/yoga/attendees"),
            expect.objectContaining({ token: "t", classCode: "c-ball" })
        ));
        expect(await screen.findByText("Mua")).toBeInTheDocument();
        expect(screen.queryByText("Failed to load the buyer list.")).toBeNull();
    });
});

/**
 * After the booking is saved, the dialog must not simply close: a PAYG buyer
 * sees the seller's transfer account and confirms the transfer there, while a
 * seller answers Paid / Not paid. Neither step may re-post the booking.
 */
describe("YogaSection booking payment step", () => {
    const bookResponse = {
        booking: { bookingCode: "b-9", paymentMode: "PAY_AS_YOU_GO", paid: false },
        requiresConfirmation: true,
        confirmToken: "cap-123",
        amount: 200000,
        transferInfo: {
            transferCode: "tf-1",
            transferIssuer: "Vietcombank",
            type: "BANK",
            transferNumber: "0123456789",
            accountName: "Nguyen Van A",
        },
    };

    const stubBookFlow = (items, sellerView = false, response = bookResponse, buyerPlan = null) => {
        pubApi.post.mockImplementation((url) => {
            if (url.endsWith("/calendar")) {
                return Promise.resolve({ data: { items, sellerView, buyerPlan } });
            }
            if (url.endsWith("/classes")) {
                return Promise.resolve({ data: { items: [] } });
            }
            if (url.endsWith("/yoga/book")) {
                return Promise.resolve({ data: response });
            }
            if (url.endsWith("/attendees")) {
                return Promise.resolve({ data: [] });
            }
            return Promise.resolve({ data: { data: {} } });
        });
        pubApi.get.mockResolvedValue({ data: [] });
    };

    const bookAsGuest = async () => {
        fireEvent.click(await screen.findByText("Ball"));
        fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: "Walk In" } });
        fireEvent.click(screen.getByRole("button", { name: "Book" }));
    };

    it.each(["DAYS", "BOOKINGS"])("uses a signed-in buyer's %s package without a transfer step", async (quotaType) => {
        useAuth.mockReturnValue({ isAuthenticated: true });
        stubBookFlow([occurrence()], false, {
            booking: { bookingCode: "paid-1", paymentMode: "PLAN", paid: true },
            requiresConfirmation: false,
        }, { quotaType, totalDays: 7, remainingDays: 5, usedBookings: 2, validUntil: "2030-01-01" });
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        fireEvent.click(await screen.findByText("Ball"));
        expect(screen.getByText(
            "This booking uses the prepaid package if it covers the class. No additional transfer is needed."
        )).toBeInTheDocument();
        expect(screen.queryByLabelText("Payment")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Book" }));

        expect(await screen.findByText(
            "Booking paid with the buyer package. No additional transfer is needed."
        )).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        expect(screen.queryByText("Transfer to complete the booking")).not.toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledWith(expect.stringContaining("/yoga/book"),
            expect.objectContaining({ paymentMode: "PLAN" }));
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/payment/confirm"))).toHaveLength(0);
    });

    it.each([
        ["PLAN", true], ["PLAN", false], ["PAY_AS_YOU_GO", true],
    ])("never prompts again for %s / paid=%s even with a stale confirmation flag", async (paymentMode, paid) => {
        stubBookFlow([occurrence()], false, {
            booking: { bookingCode: "paid-1", paymentMode, paid }, requiresConfirmation: true,
        });
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);
        await bookAsGuest();
        await screen.findByText(paymentMode === "PLAN"
            ? "Booking paid with the buyer package. No additional transfer is needed." : "Slot booked.");
        expect(screen.queryByText("Transfer to complete the booking")).not.toBeInTheDocument();
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/payment/confirm"))).toHaveLength(0);
    });

    it("skips the seller payment question when booking for a package buyer", async () => {
        stubBookFlow([occurrence()], true, {
            booking: { bookingCode: "paid-1", paymentMode: "PLAN", paid: true }, requiresConfirmation: false,
        });
        pubApi.get.mockResolvedValue({
            data: [{
                buyerUsername: "buyer01", buyerName: "Buyer One", remainingDays: 5, quotaType: "DAYS",
            }]
        });
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);
        fireEvent.click(await screen.findByText("Ball"));
        fireEvent.click(await screen.findByRole("button", { name: "Book" }));
        fireEvent.mouseDown(await screen.findByLabelText("Book for"));
        fireEvent.click(await screen.findByRole("option", { name: /Buyer One/ }));
        fireEvent.click(screen.getByRole("button", { name: "Book" }));

        await screen.findByText("Booking paid with the buyer package. No additional transfer is needed.");
        expect(screen.queryByText("Payment status")).not.toBeInTheDocument();
        expect(screen.queryByText("Transfer to complete the booking")).not.toBeInTheDocument();
        expect(pubApi.post).toHaveBeenCalledWith(expect.stringContaining("/yoga/book"),
            expect.objectContaining({ buyerUsername: "buyer01" }));
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/booking/payment"))).toHaveLength(0);
    });

    it("shows the transfer account after a guest PAYG booking and confirms it", async () => {
        stubBookFlow([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await bookAsGuest();

        expect(await screen.findByText("Transfer to complete the booking")).toBeInTheDocument();
        expect(screen.getByText("Vietcombank")).toBeInTheDocument();
        expect(screen.getByText("Amount to transfer: 200,000 ₫")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "I have transferred" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/yoga/payment/confirm"),
            expect.objectContaining({ token: "t", bookingCode: "b-9", confirmToken: "cap-123" })
        ));
        await waitFor(() => expect(
            screen.queryByText("Transfer to complete the booking")
        ).toBeNull());
        // the booking was created exactly once
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/yoga/book"))).toHaveLength(1);
    }, 20000);

    it("keeps the booking saved and unpaid when the buyer dismisses the transfer step", async () => {
        stubBookFlow([occurrence()]);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        await bookAsGuest();
        fireEvent.click(await screen.findByRole("button", { name: "Pay later" }));

        expect(await screen.findByText(
            "Booking saved. It stays unpaid until the transfer is confirmed."
        )).toBeInTheDocument();
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/payment/confirm"))).toHaveLength(0);
        expect(pubApi.post.mock.calls.filter(([url]) => url.endsWith("/yoga/book"))).toHaveLength(1);
    }, 20000);

    it("asks the seller Paid / Not paid once a booking is made on a buyer's behalf", async () => {
        stubBookFlow([occurrence()], true);
        render(<PickerProvider><YogaSection token="t" /></PickerProvider>);

        const [cell] = await screen.findAllByText("Ball");
        fireEvent.click(cell);
        fireEvent.click(await screen.findByRole("button", { name: "Book" }));

        fireEvent.change(await screen.findByLabelText(/Your name/), { target: { value: "Walk In" } });
        fireEvent.click(screen.getByRole("button", { name: "Book" }));

        expect(await screen.findByText("Payment status")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Paid" }));

        await waitFor(() => expect(pubApi.post).toHaveBeenCalledWith(
            expect.stringContaining("/yoga/seller/booking/payment"),
            expect.objectContaining({ token: "t", bookingCode: "b-9", paid: true })
        ));
        await waitFor(() => expect(screen.queryByText("Payment status")).toBeNull());
    }, 20000);
});
