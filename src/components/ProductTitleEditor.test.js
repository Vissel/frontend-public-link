import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../i18n";
import ProductTitleEditor from "./ProductTitleEditor";

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

describe("ProductTitleEditor", () => {
    it("opens a small title-only editor and saves the trimmed title", async () => {
        const onSave = jest.fn().mockResolvedValue("New title");
        const onSaved = jest.fn();
        const rowClick = jest.fn();
        render(
            <div onClick={rowClick}>
                <ProductTitleEditor
                    productId={7}
                    productName="Sale Space micro user 01 name"
                    onSave={onSave}
                    onSaved={onSaved}
                />
            </div>
        );

        fireEvent.click(screen.getByRole("button", { name: "Edit product title" }));
        expect(rowClick).not.toHaveBeenCalled();

        const input = screen.getByLabelText(/^Product title/);
        expect(input).toHaveValue("Sale Space micro user 01 name");
        fireEvent.change(input, { target: { value: "  New title  " } });
        fireEvent.submit(input);

        await waitFor(() => expect(onSave).toHaveBeenCalledWith(7, "New title"));
        await waitFor(() => expect(onSaved).toHaveBeenCalledWith("New title"));
        expect(rowClick).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("keeps the dialog open and shows a localized error when saving fails", async () => {
        const onSave = jest.fn().mockRejectedValue(new Error("network"));
        render(
            <ProductTitleEditor productId={7} productName="Old title" onSave={onSave} />
        );

        fireEvent.click(screen.getByRole("button", { name: "Edit product title" }));
        const input = screen.getByLabelText(/^Product title/);
        fireEvent.change(input, { target: { value: "New title" } });
        fireEvent.submit(input);

        expect(await screen.findByText("Failed to update the product title.")).toBeInTheDocument();
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(input).toHaveValue("New title");
    });

    it("does not call the API for a blank title", async () => {
        const onSave = jest.fn();
        render(<ProductTitleEditor productId={7} productName="Old title" onSave={onSave} />);

        fireEvent.click(screen.getByRole("button", { name: "Edit product title" }));
        const input = screen.getByLabelText(/^Product title/);
        fireEvent.change(input, { target: { value: "   " } });
        fireEvent.submit(input);

        expect(await screen.findByText("Product title is required.")).toBeInTheDocument();
        expect(onSave).not.toHaveBeenCalled();
    });

    it("renders an inert title and lets the row handle the click when editing is disabled", () => {
        const rowClick = jest.fn();
        render(
            <div onClick={rowClick}>
                <ProductTitleEditor
                    productId={7}
                    productName="Inactive title"
                    onSave={jest.fn()}
                    disabled
                />
            </div>
        );

        fireEvent.click(screen.getByText("Inactive title"));

        expect(rowClick).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("button", { name: "Edit product title" })).not.toBeInTheDocument();
    });

    it("renders a plain title without an edit control when no product ID exists", () => {
        render(<ProductTitleEditor productName="Legacy title" onSave={jest.fn()} />);

        expect(screen.getByText("Legacy title")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Edit product title" })).not.toBeInTheDocument();
    });
});
