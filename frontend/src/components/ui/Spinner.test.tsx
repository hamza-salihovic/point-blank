// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LoadingScreen } from "./LoadingScreen";
import { Spinner } from "./Spinner";

afterEach(cleanup);

it("Spinner exposes its label to screen readers", () => {
    render(<Spinner label="Loading matches" />);
    expect(screen.getByText("Loading matches").closest("[aria-hidden]")).toBeNull();
});

it("LoadingScreen exposes its label once", () => {
    render(<LoadingScreen label="Checking your session…" />);
    expect(screen.getByRole("status").textContent).toBe("Checking your session…");
    expect(screen.getByText("Checking your session…").closest("[aria-hidden]")).toBeNull();
});
