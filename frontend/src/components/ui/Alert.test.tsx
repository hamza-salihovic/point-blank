// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Alert } from "./Alert";

afterEach(cleanup);

describe("Alert", () => {
    it.each([
        ["error", "alert"],
        ["success", "status"],
        ["info", "status"],
    ] as const)("shows an icon for %s and keeps the role and exact text", (variant, role) => {
        render(<Alert variant={variant}>{"bob"} didn't get your invite</Alert>);
        const alert = screen.getByRole(role);
        expect(alert.querySelectorAll("svg")).toHaveLength(1);
        expect(alert.textContent).toBe("bob didn't get your invite");
    });
});
