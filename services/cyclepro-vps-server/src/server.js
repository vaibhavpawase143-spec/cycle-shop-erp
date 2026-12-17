const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
const { createVpsApp } = require('./app');

const PORT = Number(process.env.PORT || 4100);
const HOST = process.env.HOST || '127.0.0.1';

const app = createVpsApp();
app.listen(PORT, HOST, () => {
  console.log(`CyclePro VPS server listening on http://${HOST}:${PORT}`);
});
