"""SessionLog's grade table: each system's grades in order, and each grade as a number on one
scale, so a grade converts to any other system (the nearest number) and grades sort.

Served as GET /gym/grades where no other service provides one (gym.py), in the shape the app
reads (app/src/lib/grades.ts): {SYSTEM: [labels...], mappings: {SYSTEM: {label: number}},
custom_systems: {}}.

The numbers are SessionLog's own; they only need to put grades in order and line systems up.
The V scale's sit where climbs logged before already have them (V4 = 17.5), so those sort and
bucket together with climbs on gyms built here. Boulders and routes are separate ladders.
"""

# boulders: V scale and Font, lined up by the usual conversion (6B = V4, 7A = V6, 8A = V11)
HUECO = [
    ('VB', 11), ('V0-', 12.5), ('V0', 13), ('V0+', 13.5), ('V1', 14.2), ('V2', 14.75), ('V3', 15.5), ('V4', 17.5),
    ('V5', 19.5), ('V6', 21), ('V7', 22.25), ('V8', 23.5), ('V9', 25), ('V10', 26), ('V11', 27), ('V12', 28),
    ('V13', 29), ('V14', 30), ('V15', 31), ('V16', 32), ('V17', 33),
]
FONT = [
    ('3', 10), ('4', 13), ('4+', 13.5), ('5', 14), ('5+', 14.75), ('6A', 15), ('6A+', 16), ('6B', 17.5), ('6B+', 18.5),
    ('6C', 19.5), ('6C+', 20.25), ('7A', 21), ('7A+', 22.25), ('7B', 23.5), ('7B+', 24.25), ('7C', 25), ('7C+', 26),
    ('8A', 27), ('8A+', 28), ('8B', 29), ('8B+', 30), ('8C', 31), ('8C+', 32), ('9A', 33),
]
# routes: French, with YDS, UIAA and Ewbank lined up (6a = 5.10a, 7a = 5.11d, 8a = 5.13b)
FRENCH = [
    ('3', 3), ('4a', 5), ('4b', 5.5), ('4c', 6), ('5a', 7), ('5b', 7.5), ('5c', 8), ('6a', 9), ('6a+', 9.5), ('6b', 10),
    ('6b+', 10.5), ('6c', 11), ('6c+', 11.5), ('7a', 12), ('7a+', 12.5), ('7b', 13), ('7b+', 13.5), ('7c', 14),
    ('7c+', 14.5), ('8a', 15), ('8a+', 15.5), ('8b', 16), ('8b+', 16.5), ('8c', 17), ('8c+', 17.5), ('9a', 18),
    ('9a+', 18.5), ('9b', 19), ('9b+', 19.5), ('9c', 20),
]
YDS = [
    ('5.5', 4), ('5.6', 5), ('5.7', 5.5), ('5.8', 6.5), ('5.9', 8), ('5.10a', 9), ('5.10b', 9.5), ('5.10c', 10),
    ('5.10d', 10.5), ('5.11a', 11), ('5.11b', 11.5), ('5.11c', 11.75), ('5.11d', 12), ('5.12a', 12.5), ('5.12b', 13),
    ('5.12c', 13.5), ('5.12d', 14), ('5.13a', 14.5), ('5.13b', 15), ('5.13c', 15.5), ('5.13d', 16), ('5.14a', 16.5),
    ('5.14b', 17), ('5.14c', 17.5), ('5.14d', 18), ('5.15a', 18.5), ('5.15b', 19), ('5.15c', 19.5), ('5.15d', 20),
]
UIAA = [
    ('4', 5), ('5', 6), ('6-', 7), ('6', 7.5), ('6+', 8), ('7-', 8.5), ('7', 9), ('7+', 9.5), ('8-', 10), ('8', 10.5),
    ('8+', 11.25), ('9-', 12), ('9', 12.75), ('9+', 13.5), ('10-', 14.25), ('10', 15), ('10+', 15.75), ('11-', 16.5),
    ('11', 17.25), ('11+', 18), ('12-', 18.75), ('12', 19.5),
]
EWBANK = [(str(n), v) for n, v in zip(range(12, 40), [
    5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.75, 10.5, 11.25, 12, 12.5, 13, 13.75, 14.5, 15, 15.5, 16, 16.5, 17, 17.5, 18,
    18.5, 19, 19.5, 20,
])]

SYSTEMS = {'HUECO': HUECO, 'FONT': FONT, 'FRENCH': FRENCH, 'YDS': YDS, 'UIAA': UIAA, 'EWBANK': EWBANK}
BOULDER_SYSTEMS = ('HUECO', 'FONT')

TABLE = {
    **{k: [label for label, _ in v] for k, v in SYSTEMS.items()},
    'mappings': {k: dict(v) for k, v in SYSTEMS.items()},
    'custom_systems': {},
}


def internal(system: str | None, label: str | None) -> float | None:
    """A grade's number, or None if the table doesn't have it."""
    if not system or label is None:
        return None
    return TABLE['mappings'].get(system, {}).get(str(label))
