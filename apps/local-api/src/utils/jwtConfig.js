const isProduction = process.env.NODE_ENV === 'production';
const envSecret = String(process.env.JWT_SECRET || '').trim();

if (isProduction && !envSecret) {
  throw new Error('FATAL: JWT_SECRET environment variable is required in production');
}

const JWT_SECRET = envSecret || 'cyclepro_dev_secret_change_in_prod';

module.exports = {
  JWT_SECRET,
};
