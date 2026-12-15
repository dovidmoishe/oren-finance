// Install-time adjustments for the private balance SDKs (@gloamtrade/sdk and
// @heliuslabs/spr). Only the Solana entry point, `@gloamtrade/sdk/solana`, is
// used in this app.
//
// 1. Both SDKs need @solana/kit 8, while Privy's Solana code runs on the app's
//    5.5.1. They declare kit as a peer, which pnpm would fill with the app's
//    version. Turning that peer into their own dependency gives them kit 8 and
//    leaves sign-in and trade signing on the version they use today.
// 2. The Gloam SDK's EVM half depends on viem and circomlibjs (about sixty
//    packages). The Solana entry point imports neither, so they are left out.
//    Importing the package root (`@gloamtrade/sdk`) will fail to resolve viem;
//    remove the two deletions below if the EVM half is ever needed.
const KIT_8_CONSUMERS = new Set(['@heliuslabs/spr', '@gloamtrade/sdk']);

function readPackage(pkg) {
  if (!KIT_8_CONSUMERS.has(pkg.name)) return pkg;
  if (pkg.peerDependencies) delete pkg.peerDependencies['@solana/kit'];
  if (pkg.peerDependenciesMeta) delete pkg.peerDependenciesMeta['@solana/kit'];
  pkg.dependencies = { ...pkg.dependencies, '@solana/kit': '^8.3.0' };
  if (pkg.name === '@gloamtrade/sdk') {
    delete pkg.dependencies.viem;
    delete pkg.dependencies.circomlibjs;
  }
  return pkg;
}

module.exports = { hooks: { readPackage } };
