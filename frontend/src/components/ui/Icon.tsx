const paths =
{
    sun: (
        <>
            <circle cx="12" cy="12" r="4.5" />
            <path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M5.6 5.6v.01M18.4 5.6v.01M5.6 18.4v.01M18.4 18.4v.01" />
        </>
    ),
    moon: <path d="M11.4 3.1A9 9 0 1 0 20 17.8 10 10 0 0 1 11.4 3.1Z" />,
    error: <path d="M8.3 3h7.4L21 8.3v7.4L15.7 21H8.3L3 15.7V8.3ZM12 7.5v5M12 16.3v.01" />,
    success: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="m8 12.4 2.8 2.8L16 9.6" />
        </>
    ),
    info: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M12 11.5v5M12 7.7v.01" />
        </>
    ),
    online: <circle cx="12" cy="12" r="9" fill="currentColor" />,
    "in-game": <circle cx="12" cy="12" r="9" fill="currentColor" />,
    offline: <circle cx="12" cy="12" r="9" />,
    "arrow-left": <path d="M20 12H4M10 6l-6 6 6 6" />,
};

export type IconName = keyof typeof paths;

type IconProps =
{
    name: IconName;
    className?: string;
};

// Always decorative: the text or aria-label next to it carries the meaning.
export function Icon({ name, className = "size-4" }: IconProps)
{
    return (
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
            strokeLinecap="round" strokeLinejoin="round" className={className}>
            {paths[name]}
        </svg>
    );
}
