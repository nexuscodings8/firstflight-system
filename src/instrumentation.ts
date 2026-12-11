import type { Instrumentation } from "next";

// Every server error while rendering a page or running an action is recorded in the activity log ("Page error"),
// with the real message, so a failure seen on the live site can be traced.
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String((err as { digest: unknown }).digest) : undefined;
  // redirect() and notFound() are normal control flow, not failures.
  if (digest && /^(NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND)/.test(digest)) return;
  const { recordPageError } = await import("./lib/page-errors");
  await recordPageError({ where: "server", path: request.path, message, digest, extra: `(${context.routeType} ${context.routePath})` });
};
