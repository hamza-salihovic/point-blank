type SpinnerProps =
{
    className?: string;
    label?: string;
};

// Pass label="" when the text is already visible next to the spinner, as with an image's alt.
export function Spinner({ className = "size-4", label = "Loading" }: SpinnerProps)
{
    return (
        <>
            <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                className={`motion-safe:animate-spin ${className}`}
            >
                <circle cx="12" cy="12" r="8.5" opacity={0.25} />
                <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" />
            </svg>
            {label !== "" && <span className="sr-only">{label}</span>}
        </>
    );
}
