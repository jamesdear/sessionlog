/**
 * Adding climbs from another app's data export is on the website for now (pick.web.ts): the phone
 * would need a document picker, so a new build.
 */
export const canImportExport = false;
export type ExportResult = { added: number; known: number; gyms: { name: string; climbs: number }[] };
export async function pickAndImportExport(): Promise<ExportResult | null> {
  throw new Error('Add a data export on sessionlog.io.');
}
