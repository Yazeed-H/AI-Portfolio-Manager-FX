export const BOND_SOURCES: Record<string, string> = {
  IEF: 'https://www.blackrock.com/uk/professionals/en/products/239456/ishares-710-year-treasury-bond-etf',
  LQD: 'https://www.blackrock.com/uk/professionals/en/products/239566/ishares-iboxx-investment-grade-corporate-bond-etf-lqd',
  AGG: 'https://www.blackrock.com/uk/professionals/en/products/239458/ishares-core-u-s-aggregate-bond-etf-agg',
  TLT: 'https://www.blackrock.com/uk/professionals/en/products/239454/ishares-20-year-treasury-bond-etf',
  HYG: 'https://www.blackrock.com/uk/professionals/en/products/239565/ishares-iboxx-high-yield-corporate-bond-etf',
};

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  sept: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

export function stripHtmlToVisibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDdMonYyyy(dateText: string): Date {
  const parts = dateText.split('/');
  if (parts.length !== 3) throw new Error(`Invalid date format: ${dateText}`);
  const day = Number(parts[0]);
  const mon = MONTHS[parts[1].toLowerCase()];
  const year = Number(parts[2]);
  if (!Number.isInteger(day) || mon === undefined || !Number.isInteger(year)) {
    throw new Error(`Invalid date: ${dateText}`);
  }
  return new Date(Date.UTC(year, mon, day));
}

export function parseYtm(html: string, ticker: string, sourceUrl: string) {
  const text = stripHtmlToVisibleText(html);
  const match = text.match(
    /Average Yield to Maturity\s+(?:as of\s+)?(\d{1,2}\/[A-Za-z]+\/\d{4})\s+(-?\d+(?:\.\d+)?)\s*%/i
  );
  if (!match) {
    throw new Error(
      `Published dated YTM unavailable for ${ticker}; retry the issuer source or submit a dated issuer YTM through the AI tool.`
    );
  }
  const asOf = parseDdMonYyyy(match[1]);
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const diffDays = (todayUtc.getTime() - asOf.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0 || diffDays > 45) {
    throw new Error(`${ticker} issuer YTM is stale or future-dated (${asOf.toISOString().slice(0, 10)}).`);
  }
  const value = Number(match[2]) / 100;
  if (!Number.isFinite(value) || value <= -1 || value >= 1) {
    throw new Error(`${ticker} issuer YTM is outside the supported range.`);
  }
  return {
    ytm: value,
    as_of_date: asOf.toISOString().slice(0, 10),
    source_url: sourceUrl,
    source: 'BlackRock published Average Yield to Maturity',
    retrieved_at: new Date().toISOString(),
  };
}

export async function fetchBondYtm(ticker: string) {
  const url = BOND_SOURCES[ticker];
  if (!url) {
    throw new Error(
      `${ticker} is eligible for selection, but its issuer YTM data source is not connected yet.`
    );
  }
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en-GB,en;q=0.9' },
    signal: AbortSignal.timeout(30000),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} fetching issuer YTM for ${ticker}.`);
  }
  const html = await resp.text();
  return parseYtm(html.slice(0, 5_000_000), ticker, url);
}

export interface BondObservationInput {
  ticker: string;
  ytm: number;
  as_of_date: string;
  source_url: string;
  issuer: string;
  metric: string;
  evidence_quote: string;
}

export function validateObservation(
  observation: BondObservationInput,
  reviewedTickers: string[],
  sourceUrls: Set<string>
) {
  const ticker = observation.ticker.trim().toUpperCase();
  if (!reviewedTickers.includes(ticker)) {
    throw new Error('Apply the proposed ticker shortlist before submitting its YTM.');
  }
  const url = observation.source_url;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('Use an HTTPS source returned by web search in this conversation turn.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname || !sourceUrls.has(url)) {
    throw new Error('Use an HTTPS source returned by web search in this conversation turn.');
  }
  if (observation.metric !== 'yield_to_maturity') {
    throw new Error('Submit the published YTM metric.');
  }
  const value = observation.ytm;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= -1 || value >= 1) {
    throw new Error('YTM must be a finite annual decimal.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(observation.as_of_date)) {
    throw new Error('Invalid as_of_date format; use YYYY-MM-DD.');
  }
  const asOf = new Date(observation.as_of_date + 'T00:00:00Z');
  if (Number.isNaN(asOf.getTime())) {
    throw new Error('Invalid as_of_date.');
  }
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const diffDays = (todayUtc.getTime() - asOf.getTime()) / (1000 * 60 * 60 * 24);
  if (diffDays < 0 || diffDays > 45) {
    throw new Error('The yield observation must have a publication date within 45 days.');
  }
  if (!observation.issuer.trim() || !observation.evidence_quote.trim()) {
    throw new Error('Include the issuer and a short quotation identifying the fund and YTM.');
  }
  return {
    ...observation,
    ticker,
    ytm: Number(value),
    retrieved_at: new Date().toISOString(),
    validation: 'Search provenance, date and numeric checks; extraction supplied by AI',
  };
}
