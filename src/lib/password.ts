// Password rules shared by registration, activation and password reset (pure; unit-tested).
const COMMON = new Set(["password", "password1", "password123", "1234567890", "qwertyuiop", "firstflight", "firstflight1", "welcome123", "letmein123", "kigali2026", "rwanda2026"]);

/** Why a new password isn't acceptable, or null. Passwords are only ever stored as bcrypt hashes. */
export function passwordProblem(pw: string, confirm: string, email?: string): string | null {
  if (pw.length < 10) return "Use at least 10 characters for your password.";
  if (pw.length > 200) return "That password is too long.";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "Use both letters and numbers in your password.";
  if (COMMON.has(pw.toLowerCase())) return "That password is too easy to guess. Choose another.";
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && pw.toLowerCase().includes(local)) return "Don't use your email address in your password.";
  if (pw !== confirm) return "The passwords don't match. Enter the same password in both fields.";
  return null;
}
export const PASSWORD_HINT = "At least 10 characters, with letters and numbers.";
