/**
 * Helpers for deriving display names and avatar initials from authenticated user data.
 */

export function getUserFullName(user, fallback = 'User') {
  const name = String(user?.full_name || '').trim();
  return name || fallback;
}

export function getUserFirstName(user, fallback = 'User') {
  const fullName = getUserFullName(user, '');
  if (!fullName) return fallback;
  const parts = fullName.split(/\s+/).filter(Boolean);
  // Skip common honorifics like "Dr." or "Prof." when greeting by first name if another word exists
  if (parts.length > 1 && /^(dr|prof|mr|ms|mrs)\.?$/i.test(parts[0])) {
    return `${parts[0]} ${parts[1]}`;
  }
  return parts[0] || fallback;
}

export function getUserInitials(user, fallback = 'U', maxChars = 2) {
  const fullName = getUserFullName(user, '');
  if (!fullName) return fallback;
  const initials = fullName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .slice(0, maxChars)
    .join('')
    .toUpperCase();
  return initials || fallback;
}
