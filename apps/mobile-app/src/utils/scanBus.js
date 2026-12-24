// Lightweight callback bus for returning scanned units from /scanner to calling screens.
let pendingCallback = null;

export function setScanCallback(fn) {
  pendingCallback = fn;
}

export function emitScannedUnit(unit) {
  if (typeof pendingCallback === 'function') {
    const cb = pendingCallback;
    pendingCallback = null;
    cb(unit);
    return true;
  }
  return false;
}

export function clearScanCallback() {
  pendingCallback = null;
}
