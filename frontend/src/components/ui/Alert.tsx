import type { ReactNode } from "react";

type AlertVariant = "error" | "success" | "info";

const variantClass: Record<AlertVariant, string> = {
	error: "border-live/40 text-live-soft",
	success: "border-ok/40 text-ok",
	info: "border-line-strong text-muted",
};

type AlertProps =
{
	variant?: AlertVariant;
	children: ReactNode;
	className?: string;
};

export function Alert({ variant = "info", children, className = "" }: AlertProps)
{
	return (
		<p
			role={variant === "error" ? "alert" : "status"}
			className={`rounded-control border px-3 py-2 text-sm ${variantClass[variant]} ${className}`}
		>
			{children}
		</p>
	);
}
