import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "contrast";
type ButtonSize = "sm" | "md";

const baseClass =
    "inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors " +
    "disabled:cursor-not-allowed disabled:opacity-40";

const variantClass: Record<ButtonVariant, string> =
{
    primary: "bg-live text-white hover:bg-live-bright",
    secondary: "border border-line bg-transparent text-ink hover:bg-ink/5",
    ghost: "text-muted hover:bg-ink/5 hover:text-ink",
    contrast: "border border-white/30 text-white hover:bg-white/10",
};

const sizeClass: Record<ButtonSize, string> =
{
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2 text-sm",
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
{
    variant?: ButtonVariant;
    size?: ButtonSize;
    full?: boolean;
};

export function Button(
{
    variant = "primary",
    size = "md",
    full = false,
    className = "",
    type = "button",
    children,
    ...props
}: ButtonProps)
{
    return (
        <button
            type={type}
            className={`${baseClass} ${variantClass[variant]} ${sizeClass[size]} ${full ? "w-full" : ""} ${className}`}
            {...props}
        >
            {children}
        </button>
    );
}

export type ButtonLinkProps = LinkProps &
{
    variant?: ButtonVariant;
    size?: ButtonSize;
    full?: boolean;
    children: ReactNode;
};

export function ButtonLink(
{
    variant = "primary",
    size = "md",
    full = false,
    className = "",
    children,
    ...props
}: ButtonLinkProps)
{
    return (
        <Link
            className={`${baseClass} ${variantClass[variant]} ${sizeClass[size]} ${full ? "w-full" : ""} ${className}`}
            {...props}
        >
            {children}
        </Link>
    );
}
