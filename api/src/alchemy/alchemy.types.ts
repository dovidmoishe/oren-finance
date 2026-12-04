/** Alchemy Solana JSON-RPC / REST response shapes. */

export interface AlchemyRpcError {
  code: number;
  message: string;
}

export interface AlchemyRpcResponse<T> {
  jsonrpc: string;
  id: number | string;
  result?: T;
  error?: AlchemyRpcError;
}

export interface AlchemyTokenBalanceRaw {
  mint?: string;
  tokenAddress?: string;
  amount?: string | number;
  decimals?: number;
  uiAmount?: number | null;
  uiAmountString?: string;
}

export interface AlchemyTokenBalancesResult {
  address?: string;
  tokenBalances?: Array<{
    mint?: string;
    tokenAddress?: string;
    contractAddress?: string;
    amount?: string;
    decimals?: number;
    uiAmount?: number | null;
    uiAmountString?: string;
  }>;
}

export interface AlchemyTokenAccountRaw {
  pubkey?: string;
  account?: {
    data?: {
      parsed?: {
        info?: {
          mint?: string;
          owner?: string;
          tokenAmount?: {
            amount?: string;
            decimals?: number;
            uiAmount?: number | null;
            uiAmountString?: string;
          };
        };
      };
    };
  };
}

export interface AlchemySignatureInfo {
  signature?: string;
  slot?: number;
  blockTime?: number | null;
  err?: unknown;
  confirmationStatus?: string;
  memo?: string | null;
}

export interface AlchemyParsedTokenBalance {
  accountIndex?: number;
  mint?: string;
  owner?: string;
  uiTokenAmount?: {
    amount?: string;
    decimals?: number;
    uiAmount?: number | null;
    uiAmountString?: string;
  };
}

export interface AlchemyRawTransaction {
  slot?: number;
  blockTime?: number | null;
  transaction?: [string, string];
  meta?: {
    err?: unknown;
    loadedAddresses?: { writable?: string[]; readonly?: string[] };
    postTokenBalances?: AlchemyParsedTokenBalance[];
  } | null;
}

export interface AlchemyParsedTransaction {
  slot?: number;
  blockTime?: number | null;
  transaction?: {
    message?: {
      accountKeys?: Array<{ pubkey?: string; signer?: boolean } | string>;
      instructions?: Array<{
        program?: string;
        programId?: string;
        parsed?: { type?: string; info?: Record<string, unknown> };
      }>;
    };
  };
  meta?: {
    err?: unknown;
    fee?: number;
    /** Lamports per account, in `accountKeys` order. */
    preBalances?: number[];
    postBalances?: number[];
    preTokenBalances?: AlchemyParsedTokenBalance[];
    postTokenBalances?: AlchemyParsedTokenBalance[];
    innerInstructions?: Array<{
      index?: number;
      instructions?: Array<{
        program?: string;
        programId?: string;
        parsed?: { type?: string; info?: Record<string, unknown> };
      }>;
    }>;
  };
}

/** The parts of a DAS asset (`getAssetBatch`) that name and picture a token. */
export interface AlchemyDasAsset {
  id?: string;
  content?: {
    metadata?: { name?: string; symbol?: string };
    links?: { image?: string };
    files?: Array<{ uri?: string; cdn_uri?: string; mime?: string }>;
  };
  token_info?: { symbol?: string };
}
