import { currentAccess } from '../../api/client';
import { dataAuth } from '../../api/dataAuth';
import { DATA_URL } from '../../api/secrets';

/**
 * Who may do what, as the data server keeps it (server/people.py, server/access.py):
 * invited (may sign in), private (the private integrations: Griptonite and the other services),
 * admin (Site activity, Reports, People). fixed: an admin by the server's settings, for good.
 */
export type Person = { email: string; invited: boolean; addedAt: number | null; private: boolean; admin: boolean; fixed: boolean };
export type People = { inviteOnly: boolean; people: Person[] };

const base = () => `${DATA_URL.replace(/\/$/, '')}/people`;
// on the web the site swaps in the data token and passes the login on itself (web/Caddyfile)
const headers = async () => ({ Authorization: await dataAuth(), 'X-Login': `Bearer ${await currentAccess()}` });

async function answer(res: Response): Promise<People> {
  if (!res.ok) {
    const detail = ((await res.json().catch(() => null)) as { detail?: string } | null)?.detail;
    throw new Error(detail ?? `People: ${res.status}`);
  }
  return (await res.json()) as People;
}

/** Everyone invited or with a role. Null unless I'm an admin. */
export async function fetchPeople(): Promise<People | null> {
  const res = await fetch(base(), { headers: await headers() });
  if (res.status === 403 || res.status === 401) return null;
  return answer(res);
}

/** Invite someone (if they aren't already), and set the roles given; the others stay as they are. */
export async function setPerson(email: string, roles: { private?: boolean; admin?: boolean } = {}): Promise<People> {
  const res = await fetch(base(), { method: 'POST', headers: { ...(await headers()), 'Content-Type': 'application/json' }, body: JSON.stringify({ email, ...roles }) });
  return answer(res);
}

/** Uninvite someone and take their roles. */
export async function removePerson(email: string): Promise<People> {
  return answer(await fetch(`${base()}/${encodeURIComponent(email)}`, { method: 'DELETE', headers: await headers() }));
}
