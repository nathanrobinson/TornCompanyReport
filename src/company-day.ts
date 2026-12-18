const COMPANY_DAY_OFFSET_MS = (24 * 60 - (18 * 60 + 30)) * 60 * 1000;

export function companyDay(date = new Date()): string {
  return new Date(date.getTime() + COMPANY_DAY_OFFSET_MS).toISOString().slice(0, 10);
}
