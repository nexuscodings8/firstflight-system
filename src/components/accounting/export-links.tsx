import { PrintButton } from "@/components/print-button";

/** Print, PDF and Excel for the report on screen (same filters). */
export function ExportLinks({ type, params }: { type: string; params: Record<string, string | null | undefined> }) {
  const q = new URLSearchParams(Object.entries({ type, ...params }).filter(([, v]) => v) as [string, string][]).toString();
  return (
    <div className="no-print flex flex-wrap gap-2">
      <PrintButton label="Print" />
      <a className="btn-ghost btn-sm" href={`/staff/accounting/export?${q}&format=pdf`}>Download PDF</a>
      <a className="btn-ghost btn-sm" href={`/staff/accounting/export?${q}&format=xlsx`}>Download Excel</a>
    </div>
  );
}
