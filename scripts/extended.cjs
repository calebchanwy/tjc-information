const { build } = require('../package.json')

module.exports = {
  ...build,
  artifactName: 'TJC-Information-Extended-${version}-${os}-${arch}.${ext}',
  extraMetadata: { ...build.extraMetadata, edition: 'extended' },
  directories: { ...build.directories, output: 'dist/extended' },
  ignoredProductionDependencies: build.ignoredProductionDependencies.filter(name => name !== 'qrcode'),
  fileOptions: {
    ...build.fileOptions,
    files: build.fileOptions.files.filter(pattern => pattern !== '!src/integrations/**/*' && pattern !== '!src/remote/**/*')
  }
}
