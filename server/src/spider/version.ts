/** Small, dependency-free version comparator for spider headers. */
export function compareVersions(left: string, right: string): number {
  const parse = (value: string) =>
    String(value || '0')
      .replace(/^[vV]/, '')
      .split(/[.\-+]/)
      .map((part) => {
        const match = /^(\d+)/.exec(part);
        return match ? Number(match[1]) : 0;
      });
  const a = parse(left);
  const b = parse(right);
  const size = Math.max(a.length, b.length);
  for (let index = 0; index < size; index += 1) {
    const diff = (a[index] || 0) - (b[index] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}
