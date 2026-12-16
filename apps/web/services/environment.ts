import type { EnvironmentCapabilities } from '../types/environment';

export const financialExecutionEnabled = process.env.NEXT_PUBLIC_DEPLOYMENT_ENV !== 'preview';
export type { EnvironmentCapabilities };

/** The weekly stock bonus card. Off unless the build sets NEXT_PUBLIC_WEEKLY_REWARDS_ENABLED=true. */
export const weeklyRewardsEnabled = process.env.NEXT_PUBLIC_WEEKLY_REWARDS_ENABLED === 'true';
