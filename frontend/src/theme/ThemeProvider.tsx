import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ThemeContext } from "./ThemeContext";
import {
    applyTheme,
    readStoredPreference,
    resolveTheme,
    storePreference,
    systemTheme,
    type Theme,
    type ThemePreference,
} from "./theme";

export function ThemeProvider({ children }: { children: ReactNode })
{
    const [preference, setPreferenceState] = useState<ThemePreference>(readStoredPreference);
    const [system, setSystem] = useState<Theme>(systemTheme);

    useEffect(() =>
    {
        const query = window.matchMedia("(prefers-color-scheme: light)");
        const onChange = () => setSystem(query.matches ? "light" : "dark");
        query.addEventListener("change", onChange);
        return () => query.removeEventListener("change", onChange);
    }, []);

    const theme = preference === "system" ? system : preference;

    useEffect(() =>
    {
        applyTheme(theme);
    }, [theme]);

    const setPreference = useCallback((next: ThemePreference) =>
    {
        setPreferenceState(next);
        storePreference(next);
    }, []);

    const toggle = useCallback(() =>
    {
        setPreference(resolveTheme(preference) === "dark" ? "light" : "dark");
    }, [preference, setPreference]);

    const value = useMemo(
        () => ({ theme, preference, setPreference, toggle }),
        [theme, preference, setPreference, toggle],
    );

    return (
        <ThemeContext value={value}>
            {children}
        </ThemeContext>
    );
}
