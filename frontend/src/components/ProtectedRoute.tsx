import { LoadingScreen } from "./ui/LoadingScreen";
import { Outlet, Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";


export function ProtectedRoute()
{
    const { user, loading } = useAuth();
    if (loading) {
        return (<LoadingScreen label="Checking your session…" />);
    }
    return user !== null ? <Outlet /> : <Navigate to="/login" replace />;
}
