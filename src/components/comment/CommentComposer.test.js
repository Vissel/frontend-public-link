import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material";
import i18n from "../../i18n";
import theme from "../../theme";
import CommentComposer from "./CommentComposer";

beforeAll(async () => {
    await i18n.changeLanguage("en");
});

const fileWith = (name, bytes, type = "image/png") =>
    new File([new ArrayBuffer(bytes)], name, { type });

const input = () => screen.getByTestId("comment-file-input");
const pick = (...files) => fireEvent.change(input(), { target: { files } });

const renderComposer = (props = {}) =>
    render(
        <ThemeProvider theme={theme}>
            <CommentComposer onSubmit={jest.fn()} {...props} />
        </ThemeProvider>
    );

let handlerErrors;
const collectError = (event) => handlerErrors.push(event.error || event.message);
beforeEach(() => {
    handlerErrors = [];
    window.addEventListener("error", collectError);
});
afterEach(() => window.removeEventListener("error", collectError));

describe("CommentComposer attachment limits", () => {
    it("accepts three files that stay under the combined 1 MB cap and shows usage", () => {
        renderComposer();
        pick(
            fileWith("a.png", 400_000),
            fileWith("b.png", 300_000),
            fileWith("c.png", 200_000),
        );
        expect(screen.getByText(/3\/3 files/)).toBeInTheDocument();
        expect(screen.queryByText(/must stay under/)).not.toBeInTheDocument();
    });

    it("refuses a fourth file without dropping the current selection", () => {
        renderComposer();
        pick(fileWith("a.png", 100_000), fileWith("b.png", 100_000), fileWith("c.png", 100_000));
        pick(fileWith("d.png", 1));
        expect(screen.getByText(/At most 3 files per comment/i)).toBeInTheDocument();
        expect(screen.getByText(/3\/3 files/)).toBeInTheDocument();
        expect(handlerErrors).toHaveLength(0);
    });

    it("refuses a batch whose combined size exceeds 1 MB", () => {
        renderComposer();
        pick(fileWith("a.png", 600_000), fileWith("b.png", 600_000));
        expect(screen.getByText(/must stay under 1 MB/i)).toBeInTheDocument();
    });

    it("rejects a disallowed file type", () => {
        renderComposer();
        pick(fileWith("malware.exe", 10, "application/octet-stream"));
        expect(screen.getByText(/file type is not allowed/i)).toBeInTheDocument();
    });

    it("submits the trimmed content and files together", () => {
        const onSubmit = jest.fn();
        renderComposer({ onSubmit });
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "  hello  " } });
        pick(fileWith("a.png", 1_000));
        fireEvent.click(screen.getByRole("button", { name: /Post comment/i }));
        expect(onSubmit).toHaveBeenCalledWith({
            content: "hello",
            files: [expect.objectContaining({ name: "a.png" })],
        });
    });
});
