import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "../i18n";
import ManagePage from "./ManagePage";

// The page is two collapsible groups of collapsible sections; each child is
// exercised by its own suite, so here it is replaced by a marker that shows
// whether the page mounted it (i.e. whether the section opened).
let mockParams = new URLSearchParams();
let mockRoles = ["seller"];

jest.mock("react-router-dom", () => ({
    __esModule: true,
    useSearchParams: () => [mockParams, jest.fn()],
}));

jest.mock("../AuthContext", () => ({
    useAuth: () => ({
        username: "seller-1",
        hasAnyRole: (list) => (list || []).some((role) => mockRoles.includes(role)),
    }),
}));

jest.mock("../components/SaleEnvironmentsTable", () => ({
    __esModule: true,
    default: () => <div data-testid="sale-environments" />,
}));
jest.mock("../components/YogaPlansManager", () => ({
    __esModule: true,
    default: () => <div data-testid="yoga-plans" />,
}));
jest.mock("../components/PlanPackagesTable", () => ({
    __esModule: true,
    default: () => <div data-testid="plan-packages" />,
}));
jest.mock("../components/BookingHistory", () => ({
    __esModule: true,
    default: ({ initialOpen }) => (
        <div data-testid="booking-history" data-open={initialOpen ? "true" : "false"} />
    ),
}));
jest.mock("../form/SaleWindowEditDialog", () => ({
    __esModule: true,
    default: () => null,
}));

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

beforeEach(() => {
    mockParams = new URLSearchParams();
    mockRoles = ["seller"];
});

describe("ManagePage groups", () => {
    it("shows the two groups collapsed for a seller by default", () => {
        render(<ManagePage />);

        expect(screen.getByRole("heading", { name: "Manage" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "My link" })).toHaveAttribute("aria-expanded", "false");
        expect(screen.getByRole("button", { name: "My Booking" })).toHaveAttribute("aria-expanded", "false");
        // Nothing inside either group is mounted yet.
        expect(screen.queryByRole("button", { name: "Sale Environments" })).not.toBeInTheDocument();
        expect(screen.queryByTestId("sale-environments")).not.toBeInTheDocument();
        expect(screen.queryByTestId("booking-history")).not.toBeInTheDocument();
        expect(screen.queryByTestId("plan-packages")).not.toBeInTheDocument();
    });

    it("reveals both section bars when a group opens, sections still collapsed", () => {
        render(<ManagePage />);

        fireEvent.click(screen.getByRole("button", { name: "My link" }));

        expect(screen.getByRole("button", { name: "My link" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByRole("button", { name: "Sale Environments" })).toHaveAttribute("aria-expanded", "false");
        expect(screen.getByRole("button", { name: "Yoga payment plans" })).toHaveAttribute("aria-expanded", "false");
        // Opening the group must not fetch or expand the sections themselves.
        expect(screen.queryByTestId("sale-environments")).not.toBeInTheDocument();
        expect(screen.queryByTestId("yoga-plans")).not.toBeInTheDocument();
    });

    it("keeps the section toggles working inside an opened group", () => {
        render(<ManagePage />);
        fireEvent.click(screen.getByRole("button", { name: "My link" }));

        fireEvent.click(screen.getByRole("button", { name: "Yoga payment plans" }));
        expect(screen.getByTestId("yoga-plans")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Yoga payment plans" }));
        expect(screen.queryByTestId("yoga-plans")).not.toBeInTheDocument();
    });

    it("collapses the whole group again from its own bar", () => {
        render(<ManagePage />);

        fireEvent.click(screen.getByRole("button", { name: "My link" }));
        fireEvent.click(screen.getByRole("button", { name: "Sale Environments" }));
        expect(screen.getByTestId("sale-environments")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "My link" }));
        expect(screen.queryByTestId("sale-environments")).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Sale Environments" })).not.toBeInTheDocument();
    });

    it("opens the owning group and the linked section from a deep link", () => {
        mockParams = new URLSearchParams("expand=saleEnvironments");

        render(<ManagePage />);

        expect(screen.getByRole("button", { name: "My link" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByTestId("sale-environments")).toBeInTheDocument();
        // The sibling section stays collapsed, and the other group stays shut.
        expect(screen.queryByTestId("yoga-plans")).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "My Booking" })).toHaveAttribute("aria-expanded", "false");
    });

    it("starts the booking history open when linked with expand=history", () => {
        mockParams = new URLSearchParams("expand=history");

        render(<ManagePage />);

        expect(screen.getByRole("button", { name: "My Booking" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByTestId("booking-history")).toHaveAttribute("data-open", "true");
        expect(screen.queryByTestId("plan-packages")).not.toBeInTheDocument();
    });

    it("opens the paid plans section when linked with expand=bookingPlan", () => {
        mockParams = new URLSearchParams("expand=bookingPlan");

        render(<ManagePage />);

        expect(screen.getByRole("button", { name: "My Booking" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByTestId("plan-packages")).toBeInTheDocument();
    });

    it("hides the seller-only group from a buyer", () => {
        mockRoles = ["buyer"];

        render(<ManagePage />);

        expect(screen.queryByRole("button", { name: "My link" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Sale Environments" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Yoga payment plans" })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "My Booking" }));
        expect(screen.getByTestId("booking-history")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Paid plans" })).toBeInTheDocument();
    });
});

describe("ManagePage title", () => {
    it("titles itself after the product of the environment that was clicked", () => {
        mockParams = new URLSearchParams("productName=Yoga%20shin");

        render(<ManagePage />);

        expect(screen.getByRole("heading", { name: "Manage Yoga shin" })).toBeInTheDocument();
    });

    it("uses the business title for yoga and badminton environments", () => {
        mockParams = new URLSearchParams("productType=YOGA_BOOKING");
        render(<ManagePage />);
        expect(screen.getByRole("heading", { name: "Manage Yoga" })).toBeInTheDocument();

        mockParams = new URLSearchParams("productType=BADMINTON_COURT");
        render(<ManagePage />);
        expect(screen.getAllByRole("heading", { name: "Manage Badminton court" }).length)
            .toBeGreaterThan(0);
    });
});
