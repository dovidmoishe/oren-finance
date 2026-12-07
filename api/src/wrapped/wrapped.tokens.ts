import type { WrappedStock } from '../../types/wrapped';
import type { AlchemyDasAsset } from '../alchemy/alchemy.types';
import { WSOL_MINT } from './wrapped.trades';

/** DAS takes up to 1,000 ids per `getAssetBatch`. */
export const DAS_BATCH = 1000;

/** Jupiter's token search takes up to 100 comma-separated mints per call. */
export const JUPITER_TOKEN_BATCH = 100;

/** The parts of a Jupiter token list entry that name and picture a token. */
export interface JupiterToken {
  id?: string;
  name?: string;
  symbol?: string;
  icon?: string;
}

/** SOL is native, so DAS has nothing for it; this entry stands in. */
export const SOL_TOKEN: WrappedStock = {
  assetId: WSOL_MINT,
  ticker: 'SOL',
  name: 'Solana',
};

const MAX_TEXT = 32;

function clean(value: string | undefined): string | undefined {
  // Drop control characters and collapse spaces; token metadata is user-supplied.
  const text = [...(value ?? '')]
    .filter((char) => {
      const code = char.charCodeAt(0);
      return code > 0x1f && code !== 0x7f;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, MAX_TEXT) : undefined;
}

function httpsUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : undefined;
  } catch {
    // Not a URL: dropped like any non-https link.
    return undefined;
  }
}

export function shortMint(mint: string): string {
  return `${mint.slice(0, 4)}…`;
}

/**
 * A crypto token's name, ticker and logo from its DAS asset. A token with neither a
 * symbol nor a name is dropped as likely spam; a blank symbol falls back to a short mint.
 */
export function tokenFromAsset(
  mint: string,
  asset: AlchemyDasAsset | null | undefined,
): WrappedStock | null {
  if (mint === WSOL_MINT) return SOL_TOKEN;
  const symbol = clean(
    asset?.token_info?.symbol ?? asset?.content?.metadata?.symbol,
  );
  const name = clean(asset?.content?.metadata?.name);
  if (!symbol && !name) return null;
  const logo = httpsUrl(
    asset?.content?.links?.image ??
      asset?.content?.files?.[0]?.cdn_uri ??
      asset?.content?.files?.[0]?.uri,
  );
  return {
    assetId: mint,
    ticker: symbol ?? shortMint(mint),
    name: name ?? symbol ?? shortMint(mint),
    ...(logo ? { logo } : {}),
  };
}

/**
 * A crypto token's name, ticker and logo from Jupiter's token list, by the same rules as
 * DAS: a token with neither a symbol nor a name is dropped as likely spam.
 */
export function tokenFromJupiter(
  mint: string,
  entry: JupiterToken | undefined,
): WrappedStock | null {
  if (mint === WSOL_MINT) return SOL_TOKEN;
  const symbol = clean(entry?.symbol);
  const name = clean(entry?.name);
  if (!symbol && !name) return null;
  const logo = httpsUrl(entry?.icon);
  return {
    assetId: mint,
    ticker: symbol ?? shortMint(mint),
    name: name ?? symbol ?? shortMint(mint),
    ...(logo ? { logo } : {}),
  };
}
