/**
 * What a device does when the server tells it which database file it's talking to (every sync
 * reply carries the file's id, server/me.py). Pure, so scripts test it.
 *
 *   same     nothing: the file this device knows
 *   adopt    the first time this device hears an id: remember it
 *   resend   a different file (lost and made again), or one behind where this device got to:
 *            send everything this device has, and pull from the start (newest wins)
 *   replace  a file put back from a backup: take its sessions and hangboard sets instead of
 *            this device's, keeping only changes this device hadn't sent yet, so a mistake the
 *            restore undid isn't sent straight back
 */
export type ServerChange = 'same' | 'adopt' | 'resend' | 'replace';

export function serverChange(known: string | null, since: number, reply: { db: string; replace: boolean; rev: number }): ServerChange {
  if (!known) return 'adopt';
  if (reply.db !== known) return reply.replace ? 'replace' : 'resend';
  if (reply.rev < since) return 'resend';
  return 'same';
}
