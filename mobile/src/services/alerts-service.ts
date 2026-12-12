import { apiRequest } from './api-client'
import { DEMO_MODE } from './config'
import { readJson, writeJson } from './storage'
import type { CreatePriceAlertRequest, PriceAlert, PriceAlertList } from '@/types'

/**
 * Price alerts live on the API (`/me/price-alerts`) and arrive by email. They need a
 * signed-in account with a verified email; `enabled` says whether this account can
 * use them, and `variants` lists the tokens of one stock that can carry an alert.
 */
export function listAlerts(assetId?: string, signal?: AbortSignal): Promise<PriceAlertList> {
  if (DEMO_MODE) return Promise.resolve(demoList(assetId))
  return apiRequest<PriceAlertList>('/me/price-alerts', { query: { assetId }, signal, authenticated: true })
}

export function createAlert(request: CreatePriceAlertRequest): Promise<PriceAlert> {
  if (DEMO_MODE) return Promise.resolve(demoCreate(request))
  return apiRequest<PriceAlert>('/me/price-alerts', {
    method: 'POST',
    body: { assetId: request.assetId, mint: request.mint, direction: request.direction, target: request.target },
    authenticated: true,
  })
}

export async function deleteAlert(id: string): Promise<void> {
  if (DEMO_MODE) return demoDelete(id)
  await apiRequest(`/me/price-alerts/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true })
}

/** The API takes targets as decimal strings with at most 8 places. */
export function alertTarget(priceUsd: number) {
  return priceUsd >= 1 ? priceUsd.toFixed(2) : priceUsd.toPrecision(4)
}

// Demo mode keeps alerts on the device so the emulator runs without the API.
const DEMO_KEY = 'oren-price-alerts-demo-v2'

function demoAlerts() {
  return readJson<PriceAlert[]>(DEMO_KEY) ?? []
}

function demoList(assetId?: string): PriceAlertList {
  const alerts = demoAlerts().filter((a) => !assetId || a.assetId === assetId)
  return { enabled: true, variants: assetId ? [`demo-${assetId}`] : [], alerts }
}

function demoCreate(request: CreatePriceAlertRequest): PriceAlert {
  const alert: PriceAlert = {
    id: `${request.assetId}-${Date.now()}`,
    assetId: request.assetId,
    mint: request.mint,
    ticker: request.ticker,
    variant: request.ticker,
    direction: request.direction,
    target: request.target,
    state: 'active',
  }
  writeJson(DEMO_KEY, [alert, ...demoAlerts()])
  return alert
}

function demoDelete(id: string) {
  writeJson(
    DEMO_KEY,
    demoAlerts().filter((a) => a.id !== id),
  )
}
