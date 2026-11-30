// Staff and administrators sign in on the Staff portal; clients on the client portal.
export const isStaffEmail = (email: string) => (/@firstflight\.test$/.test(email) && !email.startsWith("client@")) || email.startsWith("new.consultant");
export const loginPath = (email: string) => (isStaffEmail(email) ? "/staff/login" : "/login");
export const notLogin = (u: URL) => !/\/login$/.test(u.pathname);
