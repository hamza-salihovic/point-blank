import type { ReactNode } from "react";

type EmptyStateProps =
{
    title: string;
    description?: string;
    action?: ReactNode;
};

export function EmptyState({ title, description, action }: EmptyStateProps)
{
    return (
        <div className="rounded-card border border-dashed border-line px-6 py-10 text-center">
            <p className="text-sm font-medium text-ink">{title}</p>
            {description !== undefined && (
                <p className="mx-auto mt-1.5 max-w-prose text-sm text-muted">{description}</p>
            )}
            {action !== undefined && <div className="mt-4 flex justify-center">{action}</div>}
        </div>
    );
}
