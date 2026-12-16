import type { ReactNode } from "react";

type PageHeaderProps =
{
    title: string;
    description?: string;
    action?: ReactNode;
};

export function PageHeader({ title, description, action }: PageHeaderProps)
{
    return (
        <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-48 flex-1">
                <h1 className="font-display text-display text-ink">{title}</h1>
                {description !== undefined && (
                    <p className="mt-2 max-w-prose text-sm text-muted">{description}</p>
                )}
            </div>
            {action}
        </header>
    );
}
