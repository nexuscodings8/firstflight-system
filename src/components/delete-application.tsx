import { ActionForm } from "@/components/action-form";
import { deleteApplicationAction } from "@/app/staff/(app)/applications/delete-actions";

/** Administrator-only: delete an application that has nothing to keep, or explain why it can't be. */
export function DeleteApplication({ id, reference, blockers }: { id: string; reference: string; blockers: string[] }) {
  return (
    <details className="card border-red-200 p-5" data-testid="delete-application">
      <summary className="cursor-pointer font-semibold text-red-700">Delete this application permanently (administrator)</summary>
      {blockers.length ? (
        <p className="mt-3 text-sm" data-testid="delete-blocked">This application can&apos;t be deleted because it has {blockers.join(", ")}, which must be kept for the accounts and records. To stop it, close it as withdrawn in Progress.</p>
      ) : (
        <ActionForm action={deleteApplicationAction} submit="Delete permanently" className="mt-3 grid max-w-md gap-2" buttonClass="btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50 justify-self-start">
          <input type="hidden" name="applicationId" value={id} /><input type="hidden" name="reference" value={reference} />
          <p className="text-sm">Only for an application that should never have existed, such as a duplicate or a test. Its checklist, documents, updates and appointments are deleted with it; the history log keeps a record. This can&apos;t be undone.</p>
          <div><label className="label" htmlFor="del-app">Type {reference} to confirm</label><input id="del-app" name="confirm" className="input" required autoComplete="off" /></div>
        </ActionForm>
      )}
    </details>
  );
}
