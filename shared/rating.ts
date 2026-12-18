export function validRating(raw: unknown): string | undefined {
  if (typeof raw !== 'string' && typeof raw !== 'number') return;
  const score = String(raw).trim();
  if (!/^\d+(\.\d+)?$/.test(score)) return;
  const number = Number(score);
  return number > 0 && number <= 10 ? score : undefined;
}
