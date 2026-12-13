import { Link } from "react-router-dom";

export function Footer()
{
    return (
        <footer className="flex justify-end gap-5 p-2.5">
            <Link to="/privacy" className="hover:underline">Privacy Policy</Link>
            <Link to="/terms" className="hover:underline">Terms of Service</Link>
        </footer>
    );
}
