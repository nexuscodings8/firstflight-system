// The "Next step" line on an application, worded for the client or for staff.
type A = {
  stage: string; status: string;
  checklist: { state: string; mandatory: boolean }[];
  invoices: { status: string; description: string; dueDate: Date | null }[];
  scheduleConfirmed?: boolean; offerLetter?: boolean; visa?: boolean;
  visaStage?: string | null; visaForm?: { status: string } | null; consultantId?: string | null;
  visaCase?: { appointmentStatus: string; biometricsStatus: string } | null;
};

/** The visa workflow's next step (six stages). */
function visaStep(app: A, who: "client" | "staff"): string | undefined {
  const missing = app.checklist.filter((c) => c.mandatory && ["PENDING", "REQUESTED", "REJECTED"].includes(c.state)).length;
  const toCheck = app.checklist.filter((c) => c.state === "UPLOADED").length;
  const unpaid = app.invoices.find((i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID");
  const c = who === "client";
  switch (app.visaStage) {
    case "REQUEST": return c ? "Your visa request is received. A consultant will be assigned to you soon." : "Assign a consultant to start the document check.";
    case "DOCUMENTS":
      if (app.visaForm?.status === "CORRECTION") return c ? "Correct your visa form below and submit it again." : "Waiting for the client to correct the visa form.";
      if (app.visaForm) return c ? "Complete and submit your visa application form below." : "Waiting for the client to complete the visa form.";
      if (!c && toCheck) return `Check ${toCheck} uploaded document${toCheck === 1 ? "" : "s"}: mark each valid or invalid.`;
      if (missing) return c ? `Upload or correct ${missing} required document${missing === 1 ? "" : "s"}.` : `Waiting for the client: ${missing} required document${missing === 1 ? " is" : "s are"} missing or invalid.`;
      return c ? "Your consultant is checking your documents." : "Every required document is valid: the visa form goes out automatically (or send it from the Visa processing panel).";
    case "FORM_COMPLETED":
      if (!app.scheduleConfirmed) return c ? "Finance is preparing your invoice." : "Finance sets the invoice amount and payment terms.";
      return unpaid ? (c ? `Pay ${unpaid.description}; your application moves to Appointment and biometrics once it's approved.` : `Waiting for the required payment: ${unpaid.description}.`) : c ? "Your payment is being checked by Finance." : "Waiting for Finance to approve the payment.";
    case "APPOINTMENT":
      if (app.visaCase?.appointmentStatus === "PENDING") return c ? "Your consultant will arrange your appointment and biometrics." : "Schedule the appointment and biometrics.";
      return c ? "Attend your appointment as scheduled below." : "Complete the appointment and biometrics, then record the embassy submission.";
    case "EMBASSY": return c ? "Your application is with the embassy. We'll tell you as soon as the decision arrives." : "Record the visa decision when it arrives.";
    case "DECISION": return c ? "The decision on your visa is below." : "Record the final outcome.";
  }
  return undefined;
}

export function nextStep(app: A, who: "client" | "staff"): string | undefined {
  if (app.status === "COMPLETED") return who === "client" ? "Your application is complete. Thank you for travelling with FIRST FLIGHT." : undefined;
  if (app.status !== "ACTIVE") return who === "client" ? "This application is closed. Contact your consultant if you have questions." : undefined;
  if (app.visaStage) return visaStep(app, who);
  const missing = app.checklist.filter((c) => c.mandatory && ["PENDING", "REQUESTED", "REJECTED"].includes(c.state)).length;
  const toCheck = app.checklist.filter((c) => c.state === "UPLOADED").length;
  const unpaid = app.invoices.filter((i) => i.status === "ISSUED" || i.status === "PARTIALLY_PAID").sort((a, b) => +(a.dueDate ?? 0) - +(b.dueDate ?? 0))[0];
  if (who === "staff") {
    if (toCheck) return `Check ${toCheck} uploaded document${toCheck === 1 ? "" : "s"}.`;
    if (missing) return `Waiting for the client to upload ${missing} required document${missing === 1 ? "" : "s"}.`;
    if (app.stage === "SUBMITTED") return "Assign a consultant and start the eligibility review.";
    if (app.stage === "ELIGIBILITY_REVIEW") return "Decide eligibility and move the application on, or close it with a message to the client.";
    if (app.stage === "DOCUMENT_SIGNING") return "Waiting for the client to sign the contract online, or upload the paper copy they signed.";
    if (unpaid) return `Waiting for payment: ${unpaid.description}.`;
    if (app.stage === "INITIAL_PAYMENT" && !app.scheduleConfirmed) return "Finance confirms the instalment schedule and issues the first invoice.";
    if (app.stage === "GETTING_OFFER") return app.offerLetter ? "Offer letter uploaded. Move to Visa processing when its payment conditions allow." : "Upload the client's offer letter when it arrives.";
    if (app.stage === "VISA_PROCESSING") return app.visa ? "Visa recorded. Move to Final collection when its payment conditions allow." : "Record the client's visa when it's issued.";
    return "Move the application to its next stage when this one is done.";
  }
  if (missing) return `Upload ${missing} required document${missing === 1 ? "" : "s"}.`;
  if (app.stage === "SUBMITTED") return "A consultant is being assigned and will review your eligibility.";
  if (app.stage === "ELIGIBILITY_REVIEW") return "Your consultant is reviewing your eligibility. We'll tell you here as soon as it's done.";
  if (app.stage === "DOCUMENT_SIGNING") return "Sign your service contract online below, or sign a paper copy at the FIRST FLIGHT office.";
  if (unpaid) return `Pay ${unpaid.description}${unpaid.dueDate ? ` by ${unpaid.dueDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}, then keep your receipt.`;
  if (app.stage === "INITIAL_PAYMENT") return "Finance is confirming your payment schedule and will send the invoice for your first instalment.";
  if (app.stage === "PROCESSING") return "Your file is being processed. We'll post every update here.";
  if (app.stage === "GETTING_OFFER") return app.offerLetter ? "Your offer letter is ready: open it below." : "We're waiting for your offer letter. You'll be notified as soon as it arrives.";
  if (app.stage === "VISA_PROCESSING") return "Your visa application is in progress. We'll tell you here as soon as there's news.";
  if (app.stage === "FINAL_COLLECTION") return "Your final documents are ready to collect at the FIRST FLIGHT office.";
  return undefined;
}
