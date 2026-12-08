import { strictFlag } from '../env-fields';

/** The weekly stock bonus as the API sees it. Treasury settings live only in the worker. */
export interface RewardsEnv {
  /** "true" opens the authenticated rewards routes. Apply migration 0037 first. */
  WEEKLY_REWARDS_ENABLED: boolean;
}

export const rewardsFields = {
  WEEKLY_REWARDS_ENABLED: strictFlag(),
};
