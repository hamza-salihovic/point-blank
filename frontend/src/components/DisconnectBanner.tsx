import { useEffect, useState } from "react";

type DisconnectBannerProps =
{
    name: string;
    // On performance.now()'s clock: when the opponent's away time runs out
    endsAt: number;
};

export function DisconnectBanner({ name, endsAt }: DisconnectBannerProps)
{
    const [now, setNow] = useState(() => performance.now());

    useEffect(() =>
    {
        const timer = setInterval(() => setNow(performance.now()), 1000);
        return () =>
        {
            clearInterval(timer);
        }
    }, [])

    const secondsLeft = Math.max(0, Math.ceil((endsAt - now) / 1000));
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = String(secondsLeft % 60).padStart(2, "0");

    return (
        <p className="fixed inset-x-0 top-16 text-center font-bold text-amber-400">
            {name} disconnected. {minutes}:{seconds} left to reconnect.
        </p>
    );
}