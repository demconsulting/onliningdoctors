export const HPCSA_PATTERN = /^[A-Z]{2,3}[0-9]{6,7}$/;

export const HPCSA_FORMAT_MESSAGE =
  "Use 2–3 letters followed by 6–7 digits, for example MP0877751.";

/** Normalise registration numbers without changing any other characters. */
export const normalizeHpcsaNumber = (value?: string | null): string =>
  (value ?? "").trim().toUpperCase().replace(/[\s-]+/g, "");

export const isValidHpcsaNumber = (value?: string | null): boolean =>
  HPCSA_PATTERN.test(normalizeHpcsaNumber(value));
