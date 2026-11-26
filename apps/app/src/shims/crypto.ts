// The browser has crypto.randomUUID; apps/web imports it from node:crypto.
export const randomUUID = () => globalThis.crypto.randomUUID();
