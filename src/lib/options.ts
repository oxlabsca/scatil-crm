/** Narrows a string from a <select> to one of a label map's keys without a cast. */
export function isKey<Key extends string>(record: Readonly<Record<Key, unknown>>, value: string): value is Key {
  return Object.hasOwn(record, value);
}

export function entriesOf<Key extends string, Value>(record: Readonly<Record<Key, Value>>): [Key, Value][] {
  const result: [Key, Value][] = [];
  for (const key in record) {
    if (Object.hasOwn(record, key)) result.push([key, record[key]]);
  }
  return result;
}

/** Splits free-typed tags ("react, aws  postgres") into a clean lower-case list. */
export function parseTags(input: string): string[] {
  return [...new Set(input.split(/[,\n]+/).map((tag) => tag.trim().toLowerCase()).filter((tag) => tag !== ""))];
}
