/** An API key as server/api_keys.py lists it: never the key itself, only its first characters. */
export type ApiKey = { id: string; name: string; scope: 'read' | 'full'; hint: string; createdAt: number; usedAt: number | null };
