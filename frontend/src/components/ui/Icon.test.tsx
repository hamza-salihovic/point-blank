// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Icon } from "./Icon";
import { PresenceDot } from "./PresenceDot";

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

describe("PresenceDot", () => {
    it.each([
        ["ONLINE", "Online", "circle[fill]"],
        ["IN_GAME", "In a game", "svg.text-amber-500 > circle[fill]:only-child"],
        ["OFFLINE", "Offline", "circle:not([fill])"],
    ] as const)("labels %s and draws its indicator", (status, label, selector) => {
        const { container, getByText } = render(<PresenceDot status={status} />);
        expect(getByText(label).className).toBe("sr-only");
        expect(container.querySelector(selector)).toBeTruthy();
    });
});
