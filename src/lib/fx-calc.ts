// Currency conversion with exact integer arithmetic (pure, unit-tested; also used in the browser for previews).
// Amounts are cents; rates are "RWF for 1 unit", kept to 6 decimals and handled as integers (×1,000,000).
const B = BigInt;
const SCALE = B(1_000_000), ZERO = B(0), TWO = B(2);

export function rateMicros(rate: string | number): bigint {
  const [i, f = ""] = String(rate).trim().split(".");
  if (!/^\d+$/.test(i) || !/^\d*$/.test(f)) throw new Error(`Bad rate ${rate}`);
  return BigInt(i) * SCALE + BigInt((f + "000000").slice(0, 6));
}
const divRound = (n: bigint, d: bigint) => (n >= ZERO ? (n * TWO + d) / (TWO * d) : -((-n * TWO + d) / (TWO * d)));

/** Original-currency cents → RWF cents, rounded half up. */
export const toRwf = (cents: number, rate: string | number) => Number(divRound(BigInt(cents) * rateMicros(rate), SCALE));
/** RWF cents → cents of a currency, rounded half up. */
export const fromRwf = (rwfCents: number, rate: string | number) => Number(divRound(BigInt(rwfCents) * SCALE, rateMicros(rate)));
/** Cents in one currency → cents in another, through RWF (the same path the books use). */
export const convert = (cents: number, fromRate: string | number, toRate: string | number) => fromRwf(toRwf(cents, fromRate), toRate);

/** A rate as people read it: "1 USD = 1,450 RWF". */
export const rateText = (currency: string, rate: string | number) => `1 ${currency} = ${Number(rate).toLocaleString("en-US", { maximumFractionDigits: 6 })} RWF`;
/** Cents as "145,000.00 RWF" (or another currency code). */
export const amountText = (cents: number, currency: string) => `${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
/** A valid rate typed by a person: positive, at most 6 decimals. */
export const parseRate = (v: string) => { const t = v.replace(/[,\s]/g, ""); return /^\d+(\.\d{1,6})?$/.test(t) && Number(t) > 0 ? t : null; };
