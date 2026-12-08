/**
 * Only allow same-site relative redirects after sign-in. Blocks open redirects such as //evil.com, /\\evil.com and
 * "/<tab>/evil.com" (browsers drop tabs and line breaks from addresses, turning it into //evil.com).
 */
export const safeNext = (n: unknown) =>
  typeof n === "string" && n.length <= 500 && n.startsWith("/") && !n.startsWith("//") && !/[\\\s\u0000-\u001f\u007f]/.test(n) ? n : null;
