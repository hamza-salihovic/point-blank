type DatabaseCheckerProps = {
  database: string | null;
  error: string | null;
};

export function DatabaseChecker({ database, error }: DatabaseCheckerProps) {
  const connected = database !== null;
  const offline = error !== null;

  return (
    <span
      className={`text-xs ${
        connected ? "text-ok" : offline ? "text-live-soft" : "text-warn"
      }`}
    >
      {connected ? `db ${database}` : offline ? "offline" : "connecting"}
    </span>
  );
}
