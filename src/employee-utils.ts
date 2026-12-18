export function isDirectorRole(role: string | null | undefined): boolean {
  return typeof role === "string" && role.trim().toLowerCase() === "director";
}
