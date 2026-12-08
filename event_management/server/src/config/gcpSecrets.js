import { SecretManagerServiceClient } from '@google-cloud/secret-manager';

const DEFAULT_SECRET_MAPPING = {
  JWT_SECRET: 'JWT_SECRET_NAME',
  STRIPE_SECRET_KEY: 'STRIPE_SECRET_KEY_NAME',
  STRIPE_WEBHOOK_SECRET: 'STRIPE_WEBHOOK_SECRET_NAME',
  SMTP_PASSWORD: 'SMTP_PASSWORD_NAME',
};

let lastLoadSummary = {
  enabled: false,
  loadedKeys: [],
};

function parseSecretMappings(env = process.env) {
  const mappings = [];

  if (env.GCP_SECRETS) {
    for (const pair of env.GCP_SECRETS.split(',')) {
      const trimmed = pair.trim();
      if (!trimmed) continue;
      const [envKey, secretResource] = trimmed.split('=').map((part) => part.trim());
      if (envKey && secretResource) {
        mappings.push([envKey, secretResource]);
      }
    }
  }

  for (const [envKey, pointerVar] of Object.entries(DEFAULT_SECRET_MAPPING)) {
    const secretName = env[pointerVar]?.trim();
    if (secretName) {
      mappings.push([envKey, secretName]);
    }
  }

  return mappings;
}

function resolveSecretVersionName(secretRef, projectId) {
  if (secretRef.startsWith('projects/')) {
    return secretRef.includes('/versions/') ? secretRef : `${secretRef}/versions/latest`;
  }
  if (!projectId) {
    throw new Error(`GOOGLE_CLOUD_PROJECT is required to resolve secret "${secretRef}"`);
  }
  return `projects/${projectId}/secrets/${secretRef}/versions/latest`;
}

export async function loadRuntimeSecrets({
  env = process.env,
  clientFactory = () => new SecretManagerServiceClient(),
} = {}) {
  const enabled = env.USE_SECRET_MANAGER === 'true' || Boolean(env.GCP_SECRETS);
  const mappings = parseSecretMappings(env);
  if (!enabled || !mappings.length) {
    lastLoadSummary = { enabled: false, loadedKeys: [] };
    return lastLoadSummary;
  }

  const projectId = env.GOOGLE_CLOUD_PROJECT;
  const forceRefresh = env.SECRET_MANAGER_FORCE_REFRESH === 'true';
  const missingMappings = mappings.filter(([envKey]) => forceRefresh || !env[envKey]);
  if (!missingMappings.length) {
    lastLoadSummary = { enabled: true, loadedKeys: [] };
    return lastLoadSummary;
  }

  const client = clientFactory();
  const loadedKeys = [];

  for (const [envKey, secretRef] of missingMappings) {
    const name = resolveSecretVersionName(secretRef, projectId);
    const [version] = await client.accessSecretVersion({ name });
    const payload = version?.payload?.data?.toString('utf8');
    if (payload) {
      env[envKey] = payload.trim();
      loadedKeys.push(envKey);
    }
  }

  lastLoadSummary = { enabled: true, loadedKeys };
  return lastLoadSummary;
}

export function getSecretManagerStatus() {
  return {
    mode: lastLoadSummary.enabled
      ? 'sdk'
      : process.env.CLOUD_RUN_SECRETS_MOUNTED === 'true' || Boolean(process.env.K_SERVICE)
        ? 'cloud-run-env'
        : 'local-env',
    loadedKeys: lastLoadSummary.loadedKeys,
  };
}
