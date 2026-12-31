/** Unambiguous timestamps for records: always UTC, never browser-locale. */
export const formatDate = (date: Date) => date.toISOString().slice(0, 10);
export const formatDateTime = (date: Date) => `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
