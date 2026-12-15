import { text } from '../env-fields';

/** Error reporting. Unset leaves reporting off. */
export interface ObservabilityEnv {
  /**
   * Sentry DSN for the API and notification worker, such as
   * https://<key>@o0.ingest.sentry.io/<project>. The signer gate never reports.
   */
  SENTRY_DSN?: string;
}

const SENTRY_DSN = /^https:\/\/[\w-]+@[\w.-]+(?::\d+)?\/(?:[\w.-]+\/)*\d+$/;

export const observabilityFields = {
  SENTRY_DSN: text().refine((value) => !value || SENTRY_DSN.test(value), {
    message: 'must be a Sentry DSN (https://<key>@<host>/<project id>)',
  }),
};
