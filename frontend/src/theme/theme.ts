export type Theme = "light" | "dark";
export type ThemePreference = Theme | "system";

export const THEME_STORAGE_KEY = "pointblank-theme";

const THEME_COLOR: Record<Theme, string> = { dark: "#0d0c0b", light: "#f7f6f3" };

export function systemTheme(): Theme
{
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function resolveTheme(preference: ThemePreference): Theme
{
    return preference === "system" ? systemTheme() : preference;
}

export function readStoredPreference(): ThemePreference
{
    try
    {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === "light" || stored === "dark" || stored === "system")
            return stored;
    }
    catch
    {
        // Storage can be blocked; the system preference still applies for this visit.
    }
    return "system";
}

export function storePreference(preference: ThemePreference): void
{
    try
    {
        window.localStorage.setItem(THEME_STORAGE_KEY, preference);
    }
    catch
    {
        // Failing to persist is not worth an error; the choice holds until reload.
    }
}

export function applyTheme(theme: Theme): void
{
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta !== null)
        meta.setAttribute("content", THEME_COLOR[theme]);
}
