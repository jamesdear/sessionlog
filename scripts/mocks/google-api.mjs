// In-memory stand-in for the Drive v3 and Sheets v4 endpoints personal/sheets.ts calls.
// Cells hold strings (RAW writes into text-formatted tabs); reads trim trailing blanks
// the way the real API does. Writing past a tab's last row is refused, as a reminder that
// the client must grow the grid first.
export function fakeGoogle() {
  const files = [];
  const calls = [];
  const state = { token: 'tok-1', n: 0 };

  const reply = (status, body) => ({ ok: status < 300, status, text: async () => JSON.stringify(body) });
  const err = (status, message, reason) => reply(status, { error: { code: status, message, errors: reason ? [{ reason }] : [] } });
  const colNo = (s) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
  function parseA1(range) {
    const m = /^'(.+)'!([A-Z]+)(\d+):([A-Z]+)(\d*)$/.exec(range);
    if (!m) throw new Error('bad range ' + range);
    return { title: m[1], c0: colNo(m[2]) - 1, r0: Number(m[3]) - 1, c1: colNo(m[4]) - 1, r1: m[5] ? Number(m[5]) - 1 : null };
  }

  async function fetch(url, init = {}) {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, url, body });
    if (init.headers?.Authorization !== `Bearer ${state.token}`) return err(401, 'Invalid Credentials');
    const u = new URL(url);
    const path = u.pathname;

    if (path === '/drive/v3/files' && method === 'GET') {
      const m = /key='(.+?)' and value='(.+?)'/.exec(u.searchParams.get('q') ?? '');
      const hit = files.filter((f) => !f.trashed && m && f.appProperties?.[m[1]] === m[2]);
      return reply(200, { files: hit.map((f) => ({ id: f.id, webViewLink: f.url })) });
    }
    if (path === '/drive/v3/files' && method === 'POST') {
      const id = `ss${++state.n}`;
      const f = { id, url: `https://docs.google.com/spreadsheets/d/${id}/edit`, appProperties: body.appProperties, name: body.name, sheets: [{ sheetId: 0, title: 'Sheet1', rowCount: 1000, columnCount: 26, cells: [] }] };
      files.push(f);
      return reply(200, { id, webViewLink: f.url });
    }

    const m = /^\/v4\/spreadsheets\/([^/:]+)(?::batchUpdate|\/values:(batchGet|batchUpdate))?$/.exec(path);
    if (!m) return err(404, 'Not found');
    const f = files.find((x) => x.id === m[1] && !x.trashed);
    if (!f) return err(404, 'Requested entity was not found.');
    const tab = (t) => f.sheets.find((s) => s.title === t);

    if (path.endsWith(':batchUpdate') && !m[2]) {
      const replies = body.requests.map((r) => {
        if (r.updateSheetProperties) {
          const s = f.sheets.find((x) => x.sheetId === r.updateSheetProperties.properties.sheetId);
          s.title = r.updateSheetProperties.properties.title;
          s.columnCount = r.updateSheetProperties.properties.gridProperties?.columnCount ?? s.columnCount;
          return {};
        }
        if (r.addSheet) {
          const sheetId = 100 + f.sheets.length;
          f.sheets.push({ sheetId, title: r.addSheet.properties.title, rowCount: 1000, columnCount: r.addSheet.properties.gridProperties?.columnCount ?? 26, cells: [] });
          return { addSheet: { properties: { sheetId } } };
        }
        if (r.appendDimension) {
          const s = f.sheets.find((x) => x.sheetId === r.appendDimension.sheetId);
          if (r.appendDimension.dimension === 'COLUMNS') s.columnCount += r.appendDimension.length;
          else s.rowCount += r.appendDimension.length;
          return {};
        }
        return {}; // repeatCell: formatting only
      });
      return reply(200, { replies });
    }
    if (m[2] === 'batchGet') {
      const valueRanges = u.searchParams.getAll('ranges').map((range) => {
        const a = parseA1(range);
        if (a.c1 + 1 > tab(a.title).columnCount) return { error: `Range (${range}) exceeds grid limits.` };
        const rows = tab(a.title).cells.slice(a.r0).map((r) => {
          const out = (r ?? []).slice(a.c0, a.c1 + 1).map((v) => v ?? '');
          while (out.length && out[out.length - 1] === '') out.pop();
          return out;
        });
        while (rows.length && !rows[rows.length - 1].length) rows.pop();
        return rows.length ? { range, values: rows } : { range };
      });
      const bad = valueRanges.find((v) => v.error);
      if (bad) return err(400, bad.error);
      return reply(200, { valueRanges });
    }
    if (m[2] === 'batchUpdate') {
      for (const d of body.data) {
        const a = parseA1(d.range);
        const s = tab(a.title);
        if (a.r0 + d.values.length > s.rowCount || a.c1 + 1 > s.columnCount) return err(400, `Range (${d.range}) exceeds grid limits.`);
        d.values.forEach((row, i) => {
          const r = (s.cells[a.r0 + i] ??= []);
          row.forEach((v, j) => (r[a.c0 + j] = String(v)));
        });
      }
      return reply(200, {});
    }
    if (method === 'GET') {
      return reply(200, { spreadsheetUrl: f.url, sheets: f.sheets.map((s) => ({ properties: { sheetId: s.sheetId, title: s.title, gridProperties: { rowCount: s.rowCount, columnCount: s.columnCount } } })) });
    }
    return err(400, 'Unsupported');
  }

  return { fetch, files, calls, state, tab: (id, title) => files.find((f) => f.id === id)?.sheets.find((s) => s.title === title) };
}
