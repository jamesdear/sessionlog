// The web build's stand-in for secrets.ts (Metro picks it on web), so no secret is ever bundled
// into a page anyone can read. The data server's token lives on our own site instead
// (web/Caddyfile): /data adds it.
export const DATA_URL = '/data';
export const DATA_TOKEN = '';
