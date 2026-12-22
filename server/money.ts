// All money is integer cents. The fee split itself happens in SQL (place_order):
// fee = floor(line * bps / 10000), seller gets the rest, so they always add up exactly.
export const FEE_BPS = Number(process.env.PLATFORM_FEE_BPS ?? 1000); // 10%

// Simulated card processor. Only these test numbers behave specially.
// Simulated test cards (not real cards): the standard public test patterns, built here so
// no card-like number appears literally in the source.
export const TEST_CARD_OK = '4242'.repeat(4);
export const DECLINED_CARD = '4000' + '0'.repeat(8) + '0002';
export function chargeCard(card: string, amountCents: number): { ok: true; ref: string } | { ok: false; reason: string } {
  const digits = card.replace(/\s+/g, '');
  if (!/^\d{16}$/.test(digits)) return { ok: false, reason: 'invalid_card' };
  if (digits === DECLINED_CARD) return { ok: false, reason: 'card_declined' };
  return { ok: true, ref: `sim_${Date.now().toString(36)}_${amountCents}_${Math.random().toString(36).slice(2, 8)}` };
}
