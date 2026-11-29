import { useEffect, useState } from "react";
import { Outlet, Navigate } from "react-router-dom";
import { type AuthUser } from "@pointblank/shared";
import { fetchMe } from "../hooks/fetchMe";

export function ProtectedRoute()
{
    const [user, setUser] = useState<AuthUser | null>(null);
    const [checking, setChecking] = useState(true);

    useEffect(() => {
        fetchMe()
            .then(setUser)
            .catch(() => setUser(null))
            .finally(() => setChecking(false));
    }, []);

    if (checking) {
        return null;
    }
    return user !== null ? <Outlet /> : <Navigate to="/login" replace />;
}