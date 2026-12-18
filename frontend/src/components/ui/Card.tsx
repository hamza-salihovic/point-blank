import type { ReactNode } from "react";

type CardProps =
{
    children: ReactNode;
    className?: string;
    padded?: boolean;
};

export function Card({ children, className = "", padded = true }: CardProps)
{
    return (
        <section className={`rounded-card border border-line bg-surface ${padded ? "p-5" : ""} ${className}`}>
            {children}
        </section>
    );
}

type CardHeaderProps =
{
    title: string;
    description?: string;
    action?: ReactNode;
};

export function CardHeader({ title, description, action }: CardHeaderProps)
{
    return (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
                <h2 className="text-base font-medium text-ink">{title}</h2>
                {description !== undefined && (
                    <p className="mt-1 text-sm text-muted">{description}</p>
                )}
            </div>
            {action}
        </div>
    );
}
