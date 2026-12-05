import type { FeedItem } from './types';

/**
 * Převod cen v cizí měně na Kč podle denního kurzu ČNB.
 *
 * Importér a celý web počítají s cenou v Kč. Shopy s cenou v EUR/PLN/USD
 * (4JAWA, Jawashop) se převádějí při importu; původní cena a měna zůstávají
 * v `raw` (originalPrice, originalCurrency, czkRate). Položka v cizí měně bez
 * známého kurzu se zahodí - raději nic než špatná cena.
 */

export const CNB_DAILY_URL =
  'https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/denni_kurz.txt';

/** Kč za 1 jednotku měny, klíč = ISO kód (EUR, PLN, ...). CZK = 1. */
export type CzkRates = Map<string, number>;

const CZK_ALIASES = new Set(['CZK', 'KČ', 'KC', '']);

/**
 * Naparsuje denní kurzovní lístek ČNB:
 *   04.12.2026 #236
 *   země|měna|množství|kód|kurz
 *   EMU|euro|1|EUR|24,305
 *   Polsko|zlotý|1|PLN|5,712
 */
export function parseCnbRates(text: string): CzkRates {
  const rates: CzkRates = new Map([['CZK', 1]]);
  for (const line of text.split(/\r?\n/)) {
    const parts = line.split('|');
    if (parts.length !== 5) continue;
    const amount = Number(parts[2]);
    const code = parts[3].trim().toUpperCase();
    const rate = Number(parts[4].replace(',', '.'));
    if (!/^[A-Z]{3}$/.test(code) || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(rate) || rate <= 0) {
      continue;
    }
    rates.set(code, rate / amount);
  }
  return rates;
}

export async function fetchCnbRates(fetchImpl: typeof fetch = fetch): Promise<CzkRates | null> {
  try {
    const response = await fetchImpl(CNB_DAILY_URL, { signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return null;
    const rates = parseCnbRates(await response.text());
    return rates.size > 1 ? rates : null;
  } catch (err) {
    console.error('Kurz ČNB se nepodařilo stáhnout:', err instanceof Error ? err.message : err);
    return null;
  }
}

export function normalizeCurrencyCode(currency: string | undefined): string {
  const code = (currency ?? '').trim().toUpperCase();
  if (CZK_ALIASES.has(code)) return 'CZK';
  if (code === 'ZŁ' || code === 'ZL') return 'PLN';
  if (code === '€') return 'EUR';
  if (code === '$') return 'USD';
  return code;
}

/**
 * Vrátí položku s cenou v Kč, nebo null, když měnu neumíme převést.
 * Položky bez měny se berou jako Kč (dosavadní chování importu).
 */
export function toCzkItem(item: FeedItem, rates: CzkRates | null): FeedItem | null {
  const code = normalizeCurrencyCode(item.priceCurrency);
  if (code === 'CZK') {
    return item.priceCurrency === undefined || item.priceCurrency === 'CZK'
      ? item
      : { ...item, priceCurrency: 'CZK' };
  }
  const rate = rates?.get(code);
  if (!rate) return null;
  return {
    ...item,
    priceVat: Math.round(item.priceVat * rate),
    priceCurrency: 'CZK',
    originalPrice: item.priceVat,
    originalCurrency: code,
    czkRate: rate,
  };
}

/**
 * Obalí zdroj položek převodem na Kč. Kurz se stahuje líně - až u první
 * položky v cizí měně - takže běžné české shopy na ČNB vůbec nesahají.
 */
export async function* convertItemsToCzk(
  items: AsyncIterable<FeedItem>,
  loadRates: () => Promise<CzkRates | null> = fetchCnbRates,
  onDropped: (item: FeedItem) => void = () => {},
): AsyncGenerator<FeedItem> {
  let rates: CzkRates | null | undefined;
  for await (const item of items) {
    if (normalizeCurrencyCode(item.priceCurrency) !== 'CZK' && rates === undefined) {
      rates = await loadRates();
    }
    const converted = toCzkItem(item, rates ?? null);
    if (converted) {
      yield converted;
    } else {
      onDropped(item);
    }
  }
}
