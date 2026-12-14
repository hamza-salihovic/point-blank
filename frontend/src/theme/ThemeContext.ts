import { createContext, useContext } from "react";
import type { Theme, ThemePreference } from "./theme";

type ThemeContextValue =
{
    theme: Theme;
    preference: ThemePreference;
    setPreference: (preference: ThemePreference) => void;
    toggle: () => void;
};

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme()
{
    const ctx = useContext(ThemeContext);
    if (ctx === null)
        throw new Error("useTheme must be used inside <ThemeProvider>");
    return ctx;
}
