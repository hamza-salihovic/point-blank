import { useEffect, useState, useCallback, useRef, type ReactNode } from "react";
import type { AuthUser, LoginPayload, RegisterPayload, UpdateProfilePayload } from "@pointblank/shared";
import { AuthContext } from "./AuthContext";
import { fetchMe } from "../hooks/fetchMe";
import { loginUser } from "../hooks/loginUser";
import { registerUser } from "../hooks/registerUser";
import { logoutUser } from "../hooks/logoutUser";
import { updateProfile as sendProfile } from "../hooks/profile";

export function AuthProvider({ children }: { children: ReactNode })
{
    const [user, setUser] = useState<AuthUser | null>(null);
    const [loading, setLoading] = useState(true);
    const authChanged = useRef(false);

    useEffect(() => {
        fetchMe()
            .then((me) =>
            {
                if (!authChanged.current)
                    setUser(me);
            })
            .catch(() =>
            {
                if (!authChanged.current)
                    setUser(null);
            })
            .finally(() => setLoading(false));
    }, []);

    async function login(payload: LoginPayload)
    {
        const me = await loginUser(payload);
        authChanged.current = true;
        setUser(me);
        setLoading(false);
    }
    async function register(payload: RegisterPayload)
    {
        const me = await registerUser(payload);
        authChanged.current = true;
        setUser(me);
        setLoading(false);
    }
    async function updateProfile(payload: UpdateProfilePayload)
    {
        const me = await sendProfile(payload);
        // Logging out while the request was running must not bring the user back
        setUser((current) => current?.id === me.id ? me : current);
        return me;
    }
    const logout = useCallback(async () =>
    {
        try
        {
            await logoutUser();
        }
        catch
        {
            // Server is unreachable, the session cookie stays valid until it expires,
            // but this tab logs out anyway so the user isn't stuck with a dead socket
            // eslint-disable-next-line no-console -- #43: approved in the review of #87
            console.warn("Logout request failed; logged out locally, the session cookie stays valid until it expires");
        }
        authChanged.current = true;
        setUser(null);
    }, []);

    return (
        <AuthContext value={{ user, loading, login, register, logout, updateProfile }}>
            {children}
        </AuthContext>
    );
}
