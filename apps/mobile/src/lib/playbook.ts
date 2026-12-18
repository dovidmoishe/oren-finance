import type { ParamSchema, Params, RunLimitsDoc } from '@/types/strategies'
import { agentNameError } from './agents'
import { currentLimits, limitErrors, paramErrors } from './strategies'

/** Older playbooks may carry the retired annual budget. Keep the active limits when replaying tested assets. */
export function playbookLimits(defaults: RunLimitsDoc, testedAssets?: string[]) {
  const limits = currentLimits(defaults)
  return testedAssets?.length ? { ...limits, allowedAssets: testedAssets } : limits
}

/** History uses the strategy settings, but never submits the agent's name or run limits. */
export function playbookErrors(schema: ParamSchema, params: Params, limits: RunLimitsDoc, name: string) {
  const testErrors = paramErrors(schema, params).map((issue) => `${issue}. Open Settings to edit it.`)
  const nameIssue = agentNameError(name)
  const startErrors = [
    ...testErrors,
    ...limitErrors(limits).map((issue) => `${issue}. Open Limits to edit it.`),
    ...(nameIssue ? [nameIssue] : []),
  ]
  return { testErrors, startErrors }
}
