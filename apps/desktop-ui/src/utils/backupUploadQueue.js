import apiClient from '../api/client';

const DB_NAME = 'cyclepro_backup_queue_v1';
const STORE_NAME = 'pending_backups';

function openQueueDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('shopId', 'shopId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function listPendingBackups(shopId) {
  try {
    const db = await openQueueDb();
    const rawItems = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = shopId ? store.index('shopId').getAll(shopId) : store.getAll();
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
      req.onerror = () => reject(req.error);
    });
    const valid = [];
    for (const item of rawItems) {
      const len = item?.bytes?.byteLength ?? item?.bytes?.length ?? 0;
      if (!item?.bytes || len === 0) {
        await removePendingBackup(item.id).catch(() => {});
      } else {
        valid.push(item);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export async function enqueuePendingBackup({ id, shopId, fileName, bytes, backupEmail }) {
  const db = await openQueueDb();
  const record = {
    id: id || `${shopId || 'shop'}-${Date.now()}`,
    shopId: shopId || 'default',
    fileName,
    bytes,
    backupEmail: backupEmail || null,
    status: 'queued',
    attempts: 0,
    lastError: null,
    createdAt: new Date().toISOString(),
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

export async function updatePendingBackup(id, patch) {
  const db = await openQueueDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      if (getReq.result) {
        store.put({ ...getReq.result, ...patch });
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function removePendingBackup(id) {
  const db = await openQueueDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function sha256FallbackHex(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[len] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  const rotr = (n, x) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t += 1) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t += 1) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0; d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((v) => v.toString(16).padStart(8, '0')).join('');
}

async function computeSha256Hex(uint8Bytes) {
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
    const hashBuf = await crypto.subtle.digest('SHA-256', uint8Bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256FallbackHex(uint8Bytes);
}

async function gzipBytesIfSupported(uint8Bytes) {
  if (typeof CompressionStream === 'undefined') {
    return { payload: uint8Bytes, isGzipped: false };
  }
  const stream = new Blob([uint8Bytes]).stream().pipeThrough(new CompressionStream('gzip'));
  const compressedBuf = await new Response(stream).arrayBuffer();
  return { payload: new Uint8Array(compressedBuf), isGzipped: true };
}

export async function clearFailedBackups(shopId) {
  const items = await listPendingBackups(shopId);
  for (const item of items) {
    if (item.status === 'failed' || !item.bytes || (item.bytes.byteLength ?? item.bytes.length ?? 0) === 0) {
      await removePendingBackup(item.id);
    }
  }
}

export async function uploadBackupBytes({ bytes, fileName, backupEmail }) {
  let rawBytes;
  if (bytes instanceof Uint8Array) rawBytes = bytes;
  else if (bytes instanceof ArrayBuffer) rawBytes = new Uint8Array(bytes);
  else if (ArrayBuffer.isView(bytes)) rawBytes = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  else if (Array.isArray(bytes)) rawBytes = new Uint8Array(bytes);
  else rawBytes = new Uint8Array(0);

  if (rawBytes.byteLength === 0) {
    throw new Error('Backup payload is empty');
  }

  const checksumHex = await computeSha256Hex(rawBytes);
  const { payload, isGzipped } = await gzipBytesIfSupported(rawBytes);
  const arrayBufferBody = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);

  const { data } = await apiClient.post('/vps-vault/sync', arrayBufferBody, {
    transformRequest: [(d) => d],
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Backup-Checksum': checksumHex,
      'X-Backup-Compressed': isGzipped ? 'gzip' : 'none',
      'X-Backup-Filename': fileName || 'latest_backup.enc',
      'X-Backup-Email': backupEmail || '',
    },
    timeout: 120000,
  });
  return { ...data, checksum_hash: checksumHex, compressed: isGzipped };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function flushPendingBackups({ shopId, backupEmail, onStatusChange }) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { uploaded: 0, failed: 0, offline: true };
  }
  const pending = await listPendingBackups(shopId);
  let uploaded = 0;
  let failed = 0;
  const backoffs = [1000, 3000];

  for (const item of pending) {
    if (item.status === 'synced') continue;
    await updatePendingBackup(item.id, { status: 'uploading', lastError: null });
    if (onStatusChange) onStatusChange({ id: item.id, status: 'uploading' });

    let success = false;
    let lastErr = null;
    let lastStatus = null;
    for (let attempt = 0; attempt <= backoffs.length; attempt += 1) {
      try {
        await uploadBackupBytes({
          bytes: item.bytes,
          fileName: item.fileName,
          backupEmail: backupEmail || item.backupEmail,
        });
        await removePendingBackup(item.id);
        uploaded += 1;
        success = true;
        if (onStatusChange) onStatusChange({ id: item.id, status: 'synced' });
        break;
      } catch (err) {
        lastStatus = err?.response?.status || null;
        lastErr = err?.response?.data?.error || err?.message || 'Upload failed';
        if (attempt < backoffs.length && (!err?.response || err.response.status >= 500)) {
          await sleep(backoffs[attempt]);
        } else {
          break;
        }
      }
    }
    if (!success) {
      if (lastStatus === 400 || lastStatus === 404 || lastErr === 'Backup payload is empty') {
        await removePendingBackup(item.id);
        continue;
      }
      failed += 1;
      await updatePendingBackup(item.id, {
        status: 'failed',
        attempts: (item.attempts || 0) + 1,
        lastError: lastErr,
      });
      if (onStatusChange) onStatusChange({ id: item.id, status: 'failed', error: lastErr });
    }
  }
  return { uploaded, failed, offline: false };
}

const SILENT_COOLDOWN_MS = 30 * 60 * 1000;

export async function runSilentAutoBackup({ shopId, backupEmail, force = false } = {}) {
  const sid = shopId || 'default';
  const tsKey = `cyclepro_last_silent_backup_at_${sid}`;
  if (!force) {
    try {
      const prev = Number(localStorage.getItem(tsKey) || 0);
      if (prev && Date.now() - prev < SILENT_COOLDOWN_MS) {
        return { skipped: true };
      }
    } catch {
      // ignore storage errors
    }
  }

  try {
    const { data } = await apiClient.post('/security/backup/now', {
      backup_type: 'AUTO_LOCAL',
    });
    const backup = data?.backup;
    if (!backup?.id) return { skipped: true };

    const dlRes = await apiClient.get(`/security/backup/download/${backup.id}`, {
      responseType: 'arraybuffer',
    });
    const bytes = new Uint8Array(dlRes.data);

    try {
      localStorage.setItem(tsKey, String(Date.now()));
    } catch {
      // ignore
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      await enqueuePendingBackup({
        id: backup.id,
        shopId: sid,
        fileName: backup.file_name,
        bytes,
        backupEmail,
      });
      return { queued: true };
    }

    try {
      await uploadBackupBytes({
        bytes,
        fileName: backup.file_name,
        backupEmail,
      });
      return { uploaded: true };
    } catch {
      await enqueuePendingBackup({
        id: backup.id,
        shopId: sid,
        fileName: backup.file_name,
        bytes,
        backupEmail,
      });
      return { queued: true };
    }
  } catch {
    return { skipped: true };
  }
}
