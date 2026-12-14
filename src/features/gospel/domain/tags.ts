/** "#Faith, Second Coming" → ['faith', 'second-coming']: lowercase, deduped, at most 20 tags (the database limit) of 30 chars. */
export function parseTags(text: string): string[] {
  const tags = text
    .split(',')
    .map((t) => t.trim().replace(/^#+/, '').toLowerCase().split(/\s+/).join('-').slice(0, 30))
    .filter(Boolean)
  return [...new Set(tags)].slice(0, 20)
}
