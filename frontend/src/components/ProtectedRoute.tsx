import { Outlet, Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";


export function ProtectedRoute()
{
    const { user, loading } = useAuth();
    if (loading) {
        return (<p className="p-4">Loading...</p>);
    }
    return user !== null ? <Outlet /> : <Navigate to="/login" replace />;
}
