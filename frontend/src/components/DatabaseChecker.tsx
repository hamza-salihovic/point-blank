type DatabaseCheckerProps = {
  database: string | null;
  error: string | null;
};

export function DatabaseChecker({ database, error }: DatabaseCheckerProps) {
  const connected = database !== null;
  const offline = error !== null;

  return (
    <span
      className={`flex items-center gap-1.5 ${
        connected ? "text-emerald-400" : offline ? "text-rose-400" : "text-zinc-400"
      }`}
    >
      <span className="size-2 rounded-full bg-current" aria-hidden="true" />
      {connected ? `db ${database}` : offline ? "offline" : "connecting"}
    </span>
  );
}
