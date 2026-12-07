/**
 * A route's hold colours. Most routes have one; special ones (a circuit's mixed or rainbow
 * routes) come as a list, `#181717:#EFDC37` or comma-separated, which isn't a colour React
 * Native can draw, so everything that paints a route colour goes through here.
 */
export function routeColors(c: string | null | undefined): string[] {
  const list = (c ?? '')
    .split(/[:,]/)
    .map((x) => x.trim())
    .filter((x) => /^#[0-9a-f]{3,8}$/i.test(x));
  return list.length ? list : ['#8B93A7'];
}
