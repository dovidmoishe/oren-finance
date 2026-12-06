import type { Signal } from './scan.ts';

export interface Company {
  name: string;
  /** Its ticker when it's public; Oren checks it's tradable before showing it as a stock. */
  ticker?: string;
  /** What in a repo points at it. Each matcher sees one signal. */
  matches: (signal: Signal) => boolean;
}

const npm = (...patterns: (string | RegExp)[]) => (s: Signal) =>
  s.kind === 'npm' && patterns.some((p) => (typeof p === 'string' ? s.name === p : p.test(s.name)));
const pypi = (...patterns: (string | RegExp)[]) => (s: Signal) =>
  s.kind === 'pypi' && patterns.some((p) => (typeof p === 'string' ? s.name === p : p.test(s.name)));
const goMod = (prefix: string) => (s: Signal) => s.kind === 'go' && s.name.startsWith(prefix);
const image = (pattern: RegExp) => (s: Signal) => s.kind === 'image' && pattern.test(s.name);
const tf = (...providers: string[]) => (s: Signal) => s.kind === 'terraform' && providers.includes(s.name);
const tool = (...names: string[]) => (s: Signal) => s.kind === 'tool' && names.includes(s.name);
const any = (...matchers: ((s: Signal) => boolean)[]) => (s: Signal) => matchers.some((m) => m(s));

/**
 * The companies behind common tools, by who builds or owns them. Descriptive only: it says what a
 * codebase is built on, never what to buy.
 */
export const COMPANIES: Company[] = [
  {
    name: 'Microsoft',
    ticker: 'MSFT',
    matches: any(
      npm('typescript', /^@azure\//, /^@microsoft\//, /^@octokit\//, '@playwright/test', 'playwright', /^@fluentui\//, 'mssql', /^vscode/),
      pypi(/^azure-/, 'playwright', 'pyright', 'mssql'),
      goMod('github.com/Azure/'),
      image(/mcr\.microsoft\.com/),
      tf('azurerm', 'azuread', 'github'),
      tool('GitHub Actions', '.NET'),
    ),
  },
  {
    name: 'Amazon',
    ticker: 'AMZN',
    matches: any(
      npm(/^@aws-sdk\//, 'aws-sdk', /^aws-cdk/, /^@aws-cdk\//, 'aws-amplify', /^@aws-amplify\//, /^@aws-lambda-powertools\//),
      pypi('boto3', 'botocore', /^aws-cdk/, 'aws-lambda-powertools', 'sagemaker'),
      goMod('github.com/aws/'),
      image(/(^|\/)amazon(linux|corretto)|public\.ecr\.aws/),
      tf('aws'),
      tool('AWS SAM', 'Serverless on AWS'),
    ),
  },
  {
    name: 'Alphabet',
    ticker: 'GOOGL',
    matches: any(
      npm(/^@google-cloud\//, 'firebase', 'firebase-admin', /^@firebase\//, 'googleapis', '@google/genai', '@google/generative-ai', /^@angular\//, 'puppeteer', 'google-protobuf', /^@tensorflow\//, 'lighthouse'),
      pypi(/^google-cloud-/, 'google-genai', 'google-generativeai', 'firebase-admin', 'tensorflow', 'jax', 'protobuf', 'google-api-python-client'),
      goMod('cloud.google.com/'),
      goMod('google.golang.org/'),
      image(/gcr\.io|pkg\.dev|distroless/),
      tf('google', 'google-beta'),
      tool('Go', 'Firebase', 'Flutter', 'Android'),
    ),
  },
  {
    name: 'Meta',
    ticker: 'META',
    matches: any(
      npm('react', 'react-dom', 'react-native', /^@stylexjs\//, 'flow-bin', 'lexical', /^@lexical\//, 'docusaurus', /^@docusaurus\//, 'relay-runtime'),
      pypi('torch', 'pytorch-lightning', 'faiss-cpu', 'faiss-gpu', 'llama-stack', 'fairseq'),
    ),
  },
  {
    name: 'NVIDIA',
    ticker: 'NVDA',
    matches: any(
      pypi(/^nvidia-/, /^cupy/, 'tensorrt', 'tritonclient', /^cuda-python/, 'nemo_toolkit'),
      npm(/^@nvidia\//),
      image(/nvcr\.io|nvidia\/cuda/),
      tool('CUDA'),
    ),
  },
  {
    name: 'Cloudflare',
    ticker: 'NET',
    matches: any(npm('wrangler', /^@cloudflare\//, 'miniflare'), pypi('cloudflare'), goMod('github.com/cloudflare/'), tf('cloudflare'), tool('Cloudflare Workers')),
  },
  {
    name: 'Oracle',
    ticker: 'ORCL',
    matches: any(npm('oracledb', 'mysql', 'mysql2'), pypi('oracledb', 'cx-oracle', 'mysqlclient', 'mysql-connector-python', 'pymysql'), image(/(^|\/)mysql(:|$)/), tf('oci'), tool('Java')),
  },
  {
    name: 'IBM',
    ticker: 'IBM',
    matches: any(npm(/^@ibm/, /^@carbon\//), pypi(/^ibm-/), image(/redhat|ubi[89]/), tool('Terraform', 'Vault', 'Ansible')),
  },
  {
    name: 'Salesforce',
    ticker: 'CRM',
    matches: any(npm(/^@slack\//, /^@salesforce\//, 'jsforce', 'heroku'), pypi('slack-sdk', 'slack-bolt', 'simple-salesforce'), tf('heroku'), tool('Heroku')),
  },
  { name: 'Adobe', ticker: 'ADBE', matches: any(npm(/^@adobe\//, /^@spectrum-/, /^@react-spectrum\//, /^@react-aria\//, 'react-aria', 'react-aria-components')) },
  { name: 'Shopify', ticker: 'SHOP', matches: any(npm(/^@shopify\//), pypi('shopifyapi')) },
  { name: 'Snowflake', ticker: 'SNOW', matches: any(npm('snowflake-sdk'), pypi(/^snowflake-/), tf('snowflake')) },
  { name: 'PayPal', ticker: 'PYPL', matches: any(npm(/^@paypal\//, 'braintree', 'paypal-rest-sdk'), pypi('braintree', 'paypalrestsdk')) },
  { name: 'Block', ticker: 'XYZ', matches: any(npm('square', 'squareup', /^@square\//), pypi('squareup')) },
  { name: 'Coinbase', ticker: 'COIN', matches: any(npm(/^@coinbase\//, 'coinbase'), pypi(/^coinbase/), goMod('github.com/coinbase/')) },
  { name: 'Apple', ticker: 'AAPL', matches: any(tool('Swift', 'Xcode'), npm(/^@apple\//)) },
  { name: 'Intel', ticker: 'INTC', matches: any(pypi('openvino', /^intel-/), image(/intel\//)) },
  { name: 'AMD', ticker: 'AMD', matches: any(pypi(/rocm/), image(/rocm\//)) },
  { name: 'Palantir', ticker: 'PLTR', matches: any(npm(/^@osdk\//), pypi('foundry-platform-sdk')) },
  { name: 'MongoDB', ticker: 'MDB', matches: any(npm('mongodb', 'mongoose'), pypi('pymongo', 'motor'), goMod('go.mongodb.org/'), image(/(^|\/)mongo(:|$)/), tf('mongodbatlas')) },
  { name: 'Datadog', ticker: 'DDOG', matches: any(npm('dd-trace', /^@datadog\//), pypi('ddtrace', 'datadog'), tf('datadog')) },
  { name: 'Twilio', ticker: 'TWLO', matches: any(npm('twilio', /^@sendgrid\//, /^@segment\//), pypi('twilio', 'sendgrid')) },
  { name: 'Atlassian', ticker: 'TEAM', matches: any(npm(/^@atlaskit\//, 'jira-client', 'jira.js'), tool('Bitbucket Pipelines')) },
  { name: 'GitLab', ticker: 'GTLB', matches: tool('GitLab CI') },
  { name: 'Vercel', matches: any(npm('next', 'vercel', /^@vercel\//, 'ai', /^@ai-sdk\//, 'turbo', 'swr'), tool('Vercel')) },
  { name: 'Stripe', matches: any(npm('stripe', /^@stripe\//, /^@privy-io\//), pypi('stripe'), goMod('github.com/stripe/')) },
  { name: 'OpenAI', matches: any(npm('openai', /^@openai\//), pypi('openai', 'tiktoken')) },
  { name: 'Anthropic', matches: any(npm(/^@anthropic-ai\//), pypi('anthropic')) },
  { name: 'Supabase', matches: any(npm(/^@supabase\//), pypi('supabase')) },
  { name: 'Docker', matches: tool('Docker') },
  { name: 'Solana', matches: any(npm(/^@solana\//, /^@coral-xyz\//, /^@solana-program\//), tool('Anchor')) },
];
