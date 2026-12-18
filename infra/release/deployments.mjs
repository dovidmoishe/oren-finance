// Production deploys are recorded as GitHub deployments, not releases.
// Releases are cut on purpose by .github/workflows/release.yml.
const SHA = /^[a-f0-9]{40}$/;
const DIGEST = /^sha256:[a-f0-9]{64}$/;

// The deploy job's `environment: production` also creates deployments, with
// the default task and no digests. This task marks the verified record.
export const PRODUCTION_TASK = 'deploy:images';

/** Run inside actions/github-script after the deploy job verified production. */
export async function recordProductionDeployment({github, context, env = process.env}) {
  const sha = env.IMAGE_TAG;
  if (!SHA.test(sha ?? '')) throw Error('Deployment record requires a full commit SHA');
  for (const key of ['API_DIGEST', 'APP_DIGEST']) if (!DIGEST.test(env[key] ?? '')) throw Error(`Invalid ${key}`);
  const rollback = Boolean(context.payload.inputs?.image_tag);
  const {data: deployment} = await github.rest.repos.createDeployment({
    ...context.repo, ref: sha, environment: 'production', task: PRODUCTION_TASK,
    auto_merge: false, required_contexts: [], production_environment: true,
    description: rollback ? 'Manual deployment / rollback' : 'Automatic production deployment',
    payload: {api_digest: env.API_DIGEST, app_digest: env.APP_DIGEST},
  });
  if (!deployment.id) throw Error(`GitHub did not create the deployment: ${deployment.message ?? 'no id'}`);
  await github.rest.repos.createDeploymentStatus({
    ...context.repo, deployment_id: deployment.id, state: 'success',
    // api-image-reuse.mjs reads this line; previews write the same format.
    description: `api ${env.API_DIGEST}`,
    environment_url: env.PUBLIC_APP_ORIGIN || undefined,
    log_url: `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`,
  });
  return deployment.id;
}

/** Verified production deployments, newest first, with the time each went live. */
export async function productionDeployments({github, repo, limit = 30}) {
  const {data: deployments} = await github.rest.repos.listDeployments({
    ...repo, environment: 'production', task: PRODUCTION_TASK, per_page: limit,
  });
  const result = [];
  for (const deployment of deployments) {
    if (!SHA.test(deployment.sha ?? '')) continue;
    const {data: statuses} = await github.rest.repos.listDeploymentStatuses({...repo, deployment_id: deployment.id, per_page: 1});
    if (statuses[0]?.state === 'success') {
      result.push({sha: deployment.sha, description: statuses[0].description, createdAt: statuses[0].created_at});
    }
  }
  return result;
}
