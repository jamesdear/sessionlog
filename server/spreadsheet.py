"""A person's database as an Excel workbook (GET /me/spreadsheet, me.py): the same data as the
SQLite file, for people who'd rather open it in Excel, Numbers or Google Sheets.

One sheet per table, in a sensible order, with friendlier names. Rows that were deleted are
left out, and so is sync bookkeeping (rev, deleted, a linked gym app's sync signature). Times stored
as ms since 1970 (ts, *_at) become real dates and times, in UTC, which a spreadsheet can sort
and chart; everything else is as stored. The SQLite file stays the complete copy.
"""
import sqlite3
from datetime import UTC, datetime

from openpyxl import Workbook
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font

# table -> sheet name; tables not listed follow, under their own names
SHEETS = {
    'climbs': 'Gym climbs',
    'sessions': 'Sessions',
    'bleau_ticks': 'bleau.info',
    'topo_ticks': 'The Topo',
    'eighta_ticks': '8a.nu',
    'moon_climbs': 'MoonBoard',
    'training_sets': 'Training sets',
    'hang_sets': 'Hangboard sets',
    'settings': 'Settings',
    'meta': 'About this file',
}
SKIP = {'rev', 'deleted', 'gt_sig'}


def _is_time(col: str) -> bool:
    return col == 'ts' or col.endswith('_at')


def _cell(col: str, v):
    if v is not None and _is_time(col) and isinstance(v, (int, float)) and v > 1e11:  # ms, not a count
        return datetime.fromtimestamp(v / 1000, UTC).replace(tzinfo=None)
    if isinstance(v, bytes):
        return v.hex()
    if isinstance(v, str) and v[:1] in '=+-@':  # never a formula
        return "'" + v
    return v


def write(con: sqlite3.Connection, path: str):
    tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
    order = [t for t in SHEETS if t in tables] + sorted(t for t in tables if t not in SHEETS)
    wb = Workbook(write_only=True)
    bold = Font(bold=True)
    for t in order:
        cols = [r[1] for r in con.execute(f'PRAGMA table_info("{t}")')]
        keep = [c for c in cols if c not in SKIP]
        where = ' WHERE deleted = 0' if 'deleted' in cols else ''
        sort = ' ORDER BY ts' if 'ts' in cols else ' ORDER BY ymd' if 'ymd' in cols else ''
        ws = wb.create_sheet(SHEETS.get(t, t)[:31])
        ws.freeze_panes = 'A2'
        for i, c in enumerate(keep):
            ws.column_dimensions[_letter(i)].width = 20 if _is_time(c) else 16
        head = []
        for c in keep:
            cell = WriteOnlyCell(ws, value=f'{c} (UTC)' if _is_time(c) else c)
            cell.font = bold
            head.append(cell)
        ws.append(head)
        q = ', '.join(f'"{c}"' for c in keep)
        for row in con.execute(f'SELECT {q} FROM "{t}"{where}{sort}'):
            ws.append([_cell(c, v) for c, v in zip(keep, row)])
    wb.save(path)


def _letter(i: int) -> str:
    s = ''
    i += 1
    while i:
        i, r = divmod(i - 1, 26)
        s = chr(65 + r) + s
    return s
