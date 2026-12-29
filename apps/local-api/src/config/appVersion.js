const configuredVersion = String(process.env.APP_VERSION || '').trim();

module.exports = configuredVersion || (
  process.env.ELECTRON_PACKAGED === '1'
    ? '0.0.0'
    : require('../../../../package.json').version
);
