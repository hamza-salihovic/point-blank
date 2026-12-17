import { createContext, useContext } from "react";
import type { AuthUser, LoginPayload, RegisterPayload, UpdateProfilePayload } from "@pointblank/shared";

type AuthContextValue =
{
    user: AuthUser | null;
    loading: boolean;
    login: (payload: LoginPayload) => Promise<void>;
    register: (payload: RegisterPayload) => Promise<void>;
    logout: () => Promise<void>;
    updateProfile: (payload: UpdateProfilePayload) => Promise<AuthUser>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth()
{
    const ctx = useContext(AuthContext);
    if (ctx === null)
        throw new Error("useAuth must be used inside <AuthProvider>");
    return ctx;
}
