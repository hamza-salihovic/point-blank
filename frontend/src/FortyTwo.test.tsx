// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { FortyTwoButton, FortyTwoLogin } from "./components/FortyTwo";
import { FinishRegistration } from "./pages/FinishRegistration";

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

it("prefills the suggested login, accepts edits and keeps the form after a conflict", async () => {
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({ username: "forty_two", formId: "test" }))
		.mockResolvedValueOnce(new Response(null, { status: 409 }));
	vi.stubGlobal("fetch", fetch);
	render(<MemoryRouter><FinishRegistration /></MemoryRouter>);
	const input = await screen.findByDisplayValue("forty_two");
	fireEvent.change(input, { target: { value: "Player" } });
	fireEvent.click(screen.getByText("Create account"));
	await screen.findByText(/Username taken/);
	expect(fetch).toHaveBeenLastCalledWith("/api/auth/42/finish", expect.objectContaining({
		body: JSON.stringify({ username: "player", formId: "test" }),
	}));
	expect(input).toHaveProperty("disabled", false);
});

it.each(["login", "register"] as const)("starts only the requested %s flow", async kind => {
	const fetch = vi.fn().mockResolvedValueOnce(Response.json({ origin: window.location.origin }))
		.mockResolvedValueOnce(new Response(null, { status: 429 }));
	vi.stubGlobal("fetch", fetch);
	render(<MemoryRouter><FortyTwoLogin kind={kind} /></MemoryRouter>);
	fireEvent.click(await screen.findByRole("button"));
	await screen.findByText(/Too many attempts/);
	expect(fetch).toHaveBeenLastCalledWith("/api/auth/42/start", expect.objectContaining({
		body: JSON.stringify({ kind }),
	}));
});

it("clears the confirmation password after a rejected link", async () => {
	vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
	render(<FortyTwoButton kind="link" />);
	const input = screen.getByLabelText(/Confirm password/);
	fireEvent.change(input, { target: { value: "wrong" } });
	fireEvent.click(screen.getByText("Link 42 account"));
	await screen.findByText(/Check your password/);
	expect(input).toHaveProperty("value", "");
});
