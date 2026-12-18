import { Outlet } from "react-router-dom";
import { Footer } from "./Footer";

export function PublicLayout()
{
    return (
        <div className="flex min-h-dvh flex-col">
            <div className="flex grow flex-col">
                <Outlet />
            </div>
            <Footer />
        </div>
    );
}
