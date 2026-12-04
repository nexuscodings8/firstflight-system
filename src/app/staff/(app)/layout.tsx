import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isStaff } from "@/lib/permissions";
import { label } from "@/lib/format";
import { AvailableNotice } from "@/components/available-notice";
import { AppShell } from "@/components/shell/app-shell";
import { staffNav } from "@/lib/staff-nav";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(undefined, "/staff");
  if (!isStaff(user.role)) redirect("/portal");
  return (
    <AppShell subtitle={`Staff dashboard · ${label(user.role)}`} roleLabel={label(user.role)} employeeNumber={user.employeeNumber} name={user.name} home={user.role === "CONTENT_MANAGER" ? "/staff/content" : "/staff"} items={await staffNav(user)}>
      {user.role === "CONSULTANT" && <AvailableNotice services={user.services} />}
      {children}
    </AppShell>
  );
}
