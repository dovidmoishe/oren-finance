const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro') // make sure this import exists
const path = require('path')

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname)

// The chat uses the web app's markdown parser as is (pure TypeScript, no imports), so both clients
// read the agent's replies the same way. Metro only sees files in folders it watches.
config.watchFolders = [
  ...(config.watchFolders ?? []),
  path.resolve(__dirname, '../web/components/agent'),
  // The button's shared description (variants, radius, press, shading).
  path.resolve(__dirname, '../web/components/ui'),
  // The wire types shared with the API (@oren/contracts, linked into node_modules).
  path.resolve(__dirname, '../../packages/contracts'),
]

// Privy: `jose` must resolve to its browser build (its node build needs zlib), and
// `isows` needs its non-exports entry, per Privy's Expo setup guide.
const defaultResolveRequest = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = defaultResolveRequest ?? context.resolveRequest
  if (moduleName === 'jose') {
    return resolve({ ...context, unstable_conditionNames: ['browser'] }, moduleName, platform)
  }
  if (moduleName === 'isows') {
    return resolve({ ...context, unstable_enablePackageExports: false }, moduleName, platform)
  }
  return resolve(context, moduleName, platform)
}

// Apply uniwind modifications before exporting
const uniwindConfig = withUniwindConfig(config, {
  // relative path to your global.css file
  cssEntryFile: './src/global.css',
  // optional: path to typings
  dtsFile: './src/uniwind-types.d.ts',
})

// Cache transforms per project; the machine-wide Metro cache can serve stale transforms from other projects.
uniwindConfig.cacheStores = ({ FileStore }) => [
  new FileStore({ root: path.join(__dirname, 'node_modules', '.cache', 'metro') }),
]

module.exports = uniwindConfig
