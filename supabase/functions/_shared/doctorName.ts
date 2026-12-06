/** One canonical title/name rule for web displays and transactional messages. */
const leadingTitle = /^(assoc\.?\s+prof\.?|prof\.?|dr\.?)(?:\s+|$)/i;
function canonicalTitle(value: string): string {
  if (/^dr\.?$/i.test(value)) return 'Dr.';
  if (/^prof\.?$/i.test(value)) return 'Prof.';
  if (/^assoc\.?\s+prof\.?$/i.test(value)) return 'Assoc. Prof.';
  return value;
}
export function normalizeDoctorName(title: string | null | undefined, full_name: string | null | undefined) {
  let name = (full_name ?? '').trim();
  let resolvedTitle = canonicalTitle((title ?? '').trim());
  let first = true;
  for (let match = name.match(leadingTitle); match; match = name.match(leadingTitle)) {
    if (first) resolvedTitle = canonicalTitle(match[1]);
    first = false;
    name = name.slice(match[0].length).trim();
  }
  return { title: resolvedTitle, full_name: name };
}
export function formatDoctorName(title: string | null | undefined, full_name: string | null | undefined): string {
  const normalized = normalizeDoctorName(title, full_name);
  if (!normalized.full_name || normalized.full_name === 'Doctor') return 'Doctor';
  return `${normalized.title || 'Dr.'} ${normalized.full_name}`;
}
