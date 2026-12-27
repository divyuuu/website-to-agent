import { z } from "zod";

/** Newest-first keyset paging: `before` is the `nextBefore` value of the previous page. */
export const pageQuery = {
  limit: z.coerce.number().int().min(1).max(100).default(25),
  before: z.coerce.number().int().min(1).optional(),
};

/** Splits `limit + 1` rows into one page and the cursor for the next one (null on the last page). */
export function toPage<T extends { seq: number }>(rows: T[], limit: number): { items: Omit<T, "seq">[]; nextBefore: number | null } {
  const page = rows.slice(0, limit);
  const items = page.map((row) => {
    const item: Omit<T, "seq"> & { seq?: number } = { ...row };
    delete item.seq;
    return item;
  });
  return { items, nextBefore: rows.length > limit ? page[page.length - 1].seq : null };
}
