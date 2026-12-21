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

async function computeSha256Hex(uint8Bytes) {
  const hashBuf = await crypto.subtle.digest('SHA-256', uint8Bytes);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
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
