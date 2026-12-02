import "server-only";
import { nextCounter } from "./counter";
import { db } from "@/db";
import { formatRef } from "./ref-format";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Atomically increments a named counter and returns the formatted reference. */
export async function nextRef(x: typeof db | Tx, prefix: string, year = new Date().getFullYear()) {
  return formatRef(prefix, year, await nextCounter(x, `${prefix}-${year}`));
}
