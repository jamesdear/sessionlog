import { currentAccess } from '../../api/client';
import { dataAuth } from '../../api/dataAuth';
import { DATA_URL } from '../../api/secrets';

/** A bug or an idea someone sent, or a crash the app sent itself, as the data server keeps it (server/feedback.py). */
export type Report = {
  id: number;
  at: number;
  email: string;
  kind: 'bug' | 'idea' | 'crash';
  text: string;
  screen: string;
  params: Record<string, unknown> | null;
  device: Record<string, unknown> | null;
  shot: boolean;
  done: boolean;
};

const base = () => `${DATA_URL.replace(/\/$/, '')}/feedback`;
// on the web the site swaps in the data token and passes the login on itself (web/Caddyfile)
const headers = async () => ({ Authorization: await dataAuth(), 'X-Login': `Bearer ${await currentAccess()}` });

export async function sendReport(r: { kind: Report['kind']; text: string; screen: string; params?: unknown; device?: unknown; shot?: string | null }) {
  const res = await fetch(base(), { method: 'POST', headers: { ...(await headers()), 'Content-Type': 'application/json' }, body: JSON.stringify(r) }).catch(() => {
    throw new Error('Couldn’t send it: are you online?');
  });
  if (!res.ok) throw new Error(res.status === 413 ? 'The picture is too big to send.' : `Couldn’t send it (${res.status}).`);
}

/** Every report, newest first. Null unless I'm an admin. */
export async function fetchReports(): Promise<Report[] | null> {
  const res = await fetch(base(), { headers: await headers() });
  if (res.status === 403 || res.status === 401) return null;
  if (!res.ok) throw new Error(`Reports: ${res.status}`);
  return ((await res.json()) as { reports: Report[] }).reports;
}

export async function setDone(id: number, done: boolean) {
  await fetch(`${base()}/${id}/done`, { method: 'POST', headers: { ...(await headers()), 'Content-Type': 'application/json' }, body: JSON.stringify({ done }) });
}

/** A report's picture as a data: URL (it needs the login, so an <Image> can't fetch it itself). */
export async function fetchShot(id: number): Promise<string | null> {
  const res = await fetch(`${base()}/${id}/shot`, { headers: await headers() });
  if (!res.ok) return null;
  const blob = await res.blob();
  return await new Promise((done) => {
    const r = new FileReader();
    r.onload = () => done(typeof r.result === 'string' ? r.result : null);
    r.onerror = () => done(null);
    r.readAsDataURL(blob);
  });
}
