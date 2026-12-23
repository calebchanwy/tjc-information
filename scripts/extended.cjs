const { build } = require('../package.json')
const { copyFile } = require('node:fs/promises')
const path = require('node:path')
const verifyPackage = require('./verify-package.cjs')

module.exports = {
  ...build,
  artifactName: 'TJC-Information-Extended-${version}-${os}-${arch}.${ext}',
  extraMetadata: { ...build.extraMetadata, edition: 'extended' },
  directories: { ...build.directories, output: 'dist/extended' },
  ignoredProductionDependencies: build.ignoredProductionDependencies.filter(name => name !== 'qrcode'),
  fileOptions: {
    ...build.fileOptions,
    files: [
      ...build.fileOptions.files.filter(pattern => pattern !== '!src/integrations/**/*' && pattern !== '!src/remote/**/*'),
      '!src/integrations/obsbot/native/**/*'
    ]
  },
  async afterPack(context) {
    const { arch, electronPlatformName, packager, appOutDir } = context
    if (electronPlatformName !== process.platform) throw new Error('Build Extended on the target operating system.')
    const helper = await require('../src/integrations/obsbot/native/build.cjs').build(require('app-builder-lib').Arch[arch])
    await copyFile(helper, path.join(packager.getResourcesDir(appOutDir), path.basename(helper)))
    await verifyPackage(context)
  }
}
