import { requireUser } from "@/lib/auth";
import { getSupport } from "@/lib/email-settings";
import { SupportContacts } from "@/components/support-contacts";

export const metadata = { title: "Contact support" };

export default async function SupportPage() {
  await requireUser(["CLIENT"], "/portal/support");
  return (
    <div className="grid gap-5">
      <h1 className="text-[clamp(26px,3vw,36px)]">Contact support</h1>
      <SupportContacts info={await getSupport()} />
    </div>
  );
}
