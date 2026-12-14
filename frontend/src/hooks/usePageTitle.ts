import { useEffect } from "react";

const SITE_NAME = "Point Blank";

export function usePageTitle(title?: string): void
{
    useEffect(() =>
    {
        document.title = title === undefined ? SITE_NAME : `${title} · ${SITE_NAME}`;
        return () =>
        {
            document.title = SITE_NAME;
        };
    }, [title]);
}
