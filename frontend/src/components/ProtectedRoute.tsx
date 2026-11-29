import { Outlet, Navigate } from "react-router-dom";

export function ProtectedRoute()
{
	const user = true;//considering that the user is logged in?
	return user ? <Outlet /> : <Navigate to="/login" replace />;
}
