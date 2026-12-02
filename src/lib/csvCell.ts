/** Quote a CSV cell and neutralise spreadsheet formula prefixes (= + - @ tab CR). */
export const csvCell = (value: unknown): string => {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
