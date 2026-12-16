// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Icon } from "./Icon";

afterEach(cleanup);

describe("Icon", () => {
    it("is hidden from screen readers and adds no text", () => {
        const { container } = render(<Icon name="error" />);
        expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
        expect(container.textContent).toBe("");
    });

    it("uses the given className instead of the default size", () => {
        const { container } = render(<Icon name="sun" className="size-6" />);
        expect(container.querySelector("svg")?.getAttribute("class")).toBe("size-6");
    });
});
