import type { ReactNode } from "react";
import { Icon } from "./Icon";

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
			className={`flex items-start gap-2 rounded-control border px-3 py-2 text-sm ${variantClass[variant]} ${className}`}
		>
			<Icon name={variant} className="mt-0.5 size-4 shrink-0" />
			<span className="min-w-0 break-words">{children}</span>
		</p>
	);
}
