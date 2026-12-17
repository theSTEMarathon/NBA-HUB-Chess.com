// Who counts as a developer (admin). Only these verified email addresses
// see the admin panel and the Remove / Ban buttons in chat.
//
// This list only controls what the page shows. The real protection is in
// database.rules.json, which holds the same two addresses. If you change one,
// change the other, then publish the rules again.
export const DEV_EMAILS = [
  'vihanrandiramj@gmail.com',
  'madusha.cmec@gmail.com'
];

export function isDeveloper(user) {
  return Boolean(user) && user.emailVerified === true &&
    DEV_EMAILS.includes(String(user.email || '').toLowerCase());
}
