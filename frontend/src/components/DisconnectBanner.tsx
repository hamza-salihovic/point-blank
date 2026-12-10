import { useEffect, useState } from "react";

type DisconnectBannerProps =
{
    name: string;
    deadline: string;
};

export function DisconnectBanner({ name, deadline }: DisconnectBannerProps)
{
    const [now, setNow] = useState(() => Date.now());

    useEffect(() =>
    {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () =>
        {
            clearInterval(timer);
        }
    }, [])

    const secondsLeft = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
    const minutes = Math.floor(secondsLeft / 60);
    const seconds = String(secondsLeft % 60).padStart(2, "0");

    return (
        <p className="fixed inset-x-0 top-16 text-center font-bold text-amber-400">
            {name} disconnected. {minutes}:{seconds} left to reconnect.
        </p>
    );
}