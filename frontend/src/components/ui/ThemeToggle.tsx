import { useTheme } from "../../theme/ThemeContext";
import { Icon } from "./Icon";

export function ThemeToggle({ className = "" }: { className?: string })
{
    const { theme, toggle } = useTheme();
    const next = theme === "dark" ? "light" : "dark";

    return (
        <button
            type="button"
            onClick={toggle}
            title={`Switch to ${next} mode`}
            aria-label={`Switch to ${next} mode`}
            className={`inline-flex size-9 items-center justify-center rounded-control border border-line bg-surface text-muted transition-colors hover:border-line-strong hover:text-ink ${className}`}
        >
            <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
    );
}
