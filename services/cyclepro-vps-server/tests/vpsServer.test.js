const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { createVpsApp, pruneArchive } = require('../src/app');

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function runTests() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'cyclepro-vps-test-'));
  const adminKey = 'test-bootstrap-secret-1234567890';
  const app = createVpsApp({
    baseDir: tmpRoot,
    adminBootstrapKey: adminKey,
    retentionDays: 30,
    minKeep: 7,
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  let passed = 0;
  const check = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  };

  try {
    await check('GET /health returns ok + timestamp', async () => {
      const r = await fetch(`${baseUrl}/health`);
      assert.strictEqual(r.status, 200);
      const body = await r.json();
      assert.strictEqual(body.ok, true);
      assert.ok(body.timestamp);
    });

    let registered;
    await check('POST /api/v1/shops/register creates shop, hashes key & rejects unauth', async () => {
      const unauth = await fetch(`${baseUrl}/api/v1/shops/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_name: 'Test Cycle' }),
      });
      assert.strictEqual(unauth.status, 401);

      const res = await fetch(`${baseUrl}/api/v1/shops/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Bootstrap-Key': adminKey,
        },
        body: JSON.stringify({
          shop_name: 'Pawar Cycle Mart!',
          owner_name: 'Vaibhav',
          city: 'Pune',
          phone: '9876543210',
        }),
      });
      assert.strictEqual(res.status, 201);
      registered = await res.json();
      assert.strictEqual(registered.shop_code, 'SHP001');
      assert.strictEqual(registered.shop_slug, 'pawar-cycle-mart');
      assert.ok(registered.backup_api_key.startsWith('cp_live_'));

      const registry = JSON.parse(
        fs.readFileSync(path.join(tmpRoot, 'development', 'shops-registry.json'), 'utf8')
      );
      assert.strictEqual(registry.shops.SHP001.api_key_hash, sha256(Buffer.from(registered.backup_api_key, 'utf8')));
      assert.strictEqual(registry.shops.SHP001.backup_api_key, undefined);
    });

    const sampleDump = Buffer.from('PGDMP-TEST-BACKUP-PAYLOAD-1234567890');
    const sampleSha = sha256(sampleDump);

    await check('POST /api/v1/backups/upload rejects unauthorized credentials', async () => {
      const form = new FormData();
      form.append('backup', new Blob([sampleDump]), 'backup.dump');
      form.append('sha256', sampleSha);
      const r = await fetch(`${baseUrl}/api/v1/backups/upload`, {
        method: 'POST',
        headers: { 'X-Shop-Code': registered.shop_code, 'X-Shop-Key': 'wrong-key' },
        body: form,
      });
      assert.strictEqual(r.status, 401);
    });

    await check('POST /api/v1/backups/upload rejects path-traversal slug', async () => {
      const form = new FormData();
      form.append('backup', new Blob([sampleDump]), 'backup.dump');
      form.append('sha256', sampleSha);
      form.append('shopSlug', '../../etc');
      const r = await fetch(`${baseUrl}/api/v1/backups/upload`, {
        method: 'POST',
        headers: {
          'X-Shop-Code': registered.shop_code,
          'X-Shop-Key': registered.backup_api_key,
        },
        body: form,
      });
      assert.strictEqual(r.status, 400);
    });

    await check('POST /api/v1/backups/upload rejects SHA-256 mismatch', async () => {
      const form = new FormData();
      form.append('backup', new Blob([sampleDump]), 'backup.dump');
      form.append('sha256', '0'.repeat(64));
      const r = await fetch(`${baseUrl}/api/v1/backups/upload`, {
        method: 'POST',
        headers: {
          'X-Shop-Code': registered.shop_code,
          'X-Shop-Key': registered.backup_api_key,
        },
        body: form,
      });
      assert.strictEqual(r.status, 400);
    });

    await check('POST /api/v1/backups/upload stores latest/, archive/ and shop-info.json', async () => {
      const form = new FormData();
      form.append('backup', new Blob([sampleDump]), 'backup.dump');
      form.append('sha256', sampleSha);
      form.append('trigger', 'manual');
      form.append('appVersion', '1.0.0');
      form.append('schemaVersion', '35');
      form.append('shopInfo', JSON.stringify({ shop_name: 'Pawar Cycle Mart', city: 'Pune' }));
      const r = await fetch(`${baseUrl}/api/v1/backups/upload`, {
        method: 'POST',
        headers: {
          'X-Shop-Code': registered.shop_code,
          'X-Shop-Key': registered.backup_api_key,
        },
        body: form,
      });
      assert.strictEqual(r.status, 200);
      const body = await r.json();
      assert.strictEqual(body.ok, true);
      assert.strictEqual(body.sha256, sampleSha);

      const shopDir = path.join(tmpRoot, 'backups', registered.folder_name);
      assert.ok(fs.existsSync(path.join(shopDir, 'latest', 'backup-latest.dump')));
      assert.ok(fs.existsSync(path.join(shopDir, 'latest', 'backup-latest.sha256')));
      const info = JSON.parse(fs.readFileSync(path.join(shopDir, 'shop-info.json'), 'utf8'));
      assert.strictEqual(info.app_version, '1.0.0');
      assert.strictEqual(info.schema_version, '35');
    });

    await check('pruneArchive keeps newest 7 and prunes older than 30 days', async () => {
      const archiveDir = path.join(tmpRoot, 'prune-test');
      fs.mkdirSync(archiveDir, { recursive: true });
      const oldTime = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
      for (let i = 0; i < 10; i += 1) {
        const f = path.join(archiveDir, `backup-old-${i}.dump`);
        fs.writeFileSync(f, `dump-${i}`);
        const t = new Date(oldTime.getTime() + i * 1000);
        fs.utimesSync(f, t, t);
      }
      const removed = pruneArchive(archiveDir, 30, 7);
      assert.strictEqual(removed, 3);
      assert.strictEqual(fs.readdirSync(archiveDir).length, 7);
    });

    await check('GET /api/v1/shops/status lists registered shop metadata', async () => {
      const r = await fetch(`${baseUrl}/api/v1/shops/status`, {
        headers: { 'X-Admin-Bootstrap-Key': adminKey },
      });
      assert.strictEqual(r.status, 200);
      const body = await r.json();
      assert.strictEqual(body.count, 1);
      assert.strictEqual(body.shops[0].shop_code, 'SHP001');
      assert.strictEqual(body.shops[0].schema_version, '35');
    });

    console.log(`\nALL VPS SERVER TESTS PASSED (${passed}/${passed})`);
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
