export const sessionIdPattern = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$";
const uuid = new RegExp(sessionIdPattern);

export function isSessionUuid(value) {
  return typeof value === "string" && value.length === 36 && uuid.test(value);
}
