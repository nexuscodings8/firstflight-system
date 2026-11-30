import { redirect } from "next/navigation";
// Alias: the client portal's sign-in lives at /login.
export default function ClientLogin() { redirect("/login"); }
