import { useId, type InputHTMLAttributes } from "react";

type BaseFieldProps =
{
    label: string;
    error?: string;
    hint?: string;
    className?: string;
};

export type FormFieldProps = InputHTMLAttributes<HTMLInputElement> & BaseFieldProps;

export function FormField({ id, label, error, hint, className = "", ...props }: FormFieldProps)
{
    const generatedId = useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;
    const describedBy = error ? errorId : hint ? hintId : undefined;

    return (
        <div className={className}>
            <label htmlFor={inputId} className="mb-1.5 block text-sm text-muted">
                {label}
            </label>
            <input
                id={inputId}
                aria-invalid={Boolean(error)}
                aria-describedby={describedBy}
                className={`w-full rounded-control border bg-surface px-3 py-2 text-sm text-ink transition-colors placeholder:text-faint ${
                    error ? "border-live/60" : "border-line focus:border-line-strong"
                }`}
                {...props}
            />
            {error ? (
                <p id={errorId} role="alert" className="mt-1.5 text-xs text-live-soft">
                    {error}
                </p>
            ) : hint ? (
                <p id={hintId} className="mt-1.5 text-xs text-faint">
                    {hint}
                </p>
            ) : null}
        </div>
    );
}
