import { Spinner } from "./Spinner";

export function LoadingScreen({ label = "Loading…" }: { label?: string })
{
    return (
        <div role="status" className="flex min-h-[40vh] items-center justify-center gap-3 p-6 text-sm text-muted">
            <Spinner className="size-4" label={label} />
            <span>{label}</span>
        </div>
    );
}
