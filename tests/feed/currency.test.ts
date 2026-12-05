import { describe, expect, it } from 'vitest';
import {
  convertItemsToCzk,
  normalizeCurrencyCode,
  parseCnbRates,
  toCzkItem,
} from '../../src/lib/feed/currency';
import type { FeedItem } from '../../src/lib/feed/types';

const CNB = `04.12.2026 #236
země|měna|množství|kód|kurz
EMU|euro|1|EUR|24,305
Polsko|zlotý|1|PLN|5,712
Maďarsko|forint|100|HUF|6,214
`;

const item = (priceVat: number, priceCurrency?: string): FeedItem => ({
  itemId: 'x',
  productName: 'Těsnění hlavy Jawa 90',
  priceVat,
  priceCurrency,
  url: 'https://example.test/p/x',
});

describe('parseCnbRates', () => {
  it('čte kurz na 1 jednotku včetně množství', () => {
    const rates = parseCnbRates(CNB);
    expect(rates.get('CZK')).toBe(1);
    expect(rates.get('EUR')).toBeCloseTo(24.305);
    expect(rates.get('PLN')).toBeCloseTo(5.712);
    expect(rates.get('HUF')).toBeCloseTo(0.06214);
  });
});

describe('normalizeCurrencyCode', () => {
  it('Kč a prázdné = CZK, zł = PLN', () => {
    expect(normalizeCurrencyCode(undefined)).toBe('CZK');
    expect(normalizeCurrencyCode('Kč')).toBe('CZK');
    expect(normalizeCurrencyCode('czk')).toBe('CZK');
    expect(normalizeCurrencyCode('zł')).toBe('PLN');
    expect(normalizeCurrencyCode('eur')).toBe('EUR');
  });
});

describe('toCzkItem', () => {
  const rates = parseCnbRates(CNB);

  it('CZK a bez měny nechá být', () => {
    expect(toCzkItem(item(179), rates)?.priceVat).toBe(179);
    expect(toCzkItem(item(179, 'CZK'), rates)?.priceVat).toBe(179);
  });

  it('EUR převede a zachová původní cenu', () => {
    const converted = toCzkItem(item(9.5, 'EUR'), rates);
    expect(converted?.priceVat).toBe(231);
    expect(converted?.priceCurrency).toBe('CZK');
    expect(converted?.originalPrice).toBe(9.5);
    expect(converted?.originalCurrency).toBe('EUR');
  });

  it('cizí měna bez kurzu se zahodí', () => {
    expect(toCzkItem(item(10, 'USD'), rates)).toBeNull();
    expect(toCzkItem(item(10, 'EUR'), null)).toBeNull();
  });
});

describe('convertItemsToCzk', () => {
  async function* source(items: FeedItem[]) {
    yield* items;
  }

  it('kurz stahuje jen kvůli cizí měně a jen jednou', async () => {
    let loads = 0;
    const load = async () => {
      loads += 1;
      return parseCnbRates(CNB);
    };
    const out: FeedItem[] = [];
    for await (const it of convertItemsToCzk(source([item(100)]), load)) out.push(it);
    expect(loads).toBe(0);

    const dropped: FeedItem[] = [];
    for await (const it of convertItemsToCzk(
      source([item(1, 'EUR'), item(2, 'PLN'), item(3, 'USD')]),
      load,
      (d) => dropped.push(d),
    )) {
      out.push(it);
    }
    expect(loads).toBe(1);
    expect(out.map((i) => i.priceVat)).toEqual([100, 24, 11]);
    expect(dropped).toHaveLength(1);
  });
});
