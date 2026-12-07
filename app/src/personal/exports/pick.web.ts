import { mergeChanges, useAscents } from '../../store/records';
import { readZip } from './files';
import { fromGriptoniteExport, isGriptoniteExport } from './griptonite';

/**
 * Adding climbs from another app's data export, on the website: pick its .zip (or the CSV files
 * in it). It's read here, in the browser; the climbs go into this device's logbook like any
 * logged here, and from there to your SessionLog database.
 */
export const canImportExport = true;

export type ExportResult = { added: number; known: number; gyms: { name: string; climbs: number }[] };

const MAX_FILE = 64 * 1024 * 1024;

export function pickAndImportExport(): Promise<ExportResult | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.zip,.csv,application/zip,text/csv';
    input.style.display = 'none';
    input.setAttribute('data-sessionlog', 'import-export');
    document.body.appendChild(input); // Safari can skip the change event otherwise
    input.onchange = () => {
      const picked = [...(input.files ?? [])];
      input.remove();
      if (!picked.length) return resolve(null);
      importFiles(picked).then(resolve, reject);
    };
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    input.click();
  });
}

async function importFiles(picked: File[]): Promise<ExportResult> {
  const files = new Map<string, string>();
  const text = new TextDecoder();
  for (const f of picked) {
    if (f.size > MAX_FILE) throw new Error(`${f.name} is too big to be a data export.`);
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (/\.zip$/i.test(f.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) {
      for (const [name, b] of await readZip(bytes)) if (/\.csv$/i.test(name)) files.set(name, text.decode(b));
    } else files.set(f.name.split('/').pop()!, text.decode(bytes));
  }
  if (!isGriptoniteExport(files)) throw new Error('This doesn’t look like a data export SessionLog can read. Pick the .zip as it came, or its Attempts.csv.');
  const r = fromGriptoniteExport(files, useAscents.getState().items);
  const added = r.changes.length ? mergeChanges(r.changes, { origin: null, onlyNew: true }) : 0;
  return { added, known: r.known + r.changes.length - added, gyms: r.gyms };
}
