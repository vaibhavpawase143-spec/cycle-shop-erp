import { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  Globe,
  RefreshCw,
  Save,
  ShieldAlert,
  Smartphone,
  Trash2,
  Wifi,
} from 'lucide-react';
import apiClient from '../../api/client';

export default function MobilePairingPanel({
  offlineSync,
  isOwner,
  canManage,
  saving,
  onSaveVpsUrl,
}) {
  const [pairingInfo, setPairingInfo] = useState(null);
  const [selectedLanUrl, setSelectedLanUrl] = useState('');
  const [vpsUrlInput, setVpsUrlInput] = useState(offlineSync?.mobile_vps_url || '');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [revokingId, setRevokingId] = useState('');
  const [actioningId, setActioningId] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [roleScope, setRoleScope] = useState('OWNER');
  const [generatingQr, setGeneratingQr] = useState(false);
  const [signedPairingToken, setSignedPairingToken] = useState('');
  const [unlockedScope, setUnlockedScope] = useState('');

  useEffect(() => {
    setVpsUrlInput(offlineSync?.mobile_vps_url || '');
  }, [offlineSync?.mobile_vps_url]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [devicesRes, pairingRes] = await Promise.all([
        apiClient.get('/mobile/devices').catch((e) => ({ data: { devices: [] }, _err: e })),
        isOwner
          ? apiClient.get('/mobile/pairing-info')
          : Promise.resolve({ data: null }),
      ]);

      setDevices(devicesRes?.data?.devices || []);
      if (pairingRes?.data) {
        setPairingInfo(pairingRes.data);
        setSelectedLanUrl((prev) => {
          const urls = pairingRes.data.lan_urls || [];
          if (prev && urls.includes(prev)) return prev;
          return pairingRes.data.primary_lan_url || urls[0] || '';
        });
        if (!offlineSync?.mobile_vps_url && pairingRes.data.mobile_vps_url) {
          setVpsUrlInput((prev) => prev || pairingRes.data.mobile_vps_url);
        }
      }
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to load mobile pairing details');
    } finally {
      setLoading(false);
    }
  }, [isOwner, offlineSync?.mobile_vps_url]);

  useEffect(() => {
    loadData();
    const timer = setInterval(() => {
      loadData();
    }, 5000);
    return () => clearInterval(timer);
  }, [loadData]);

  const qrPayload = useMemo(() => {
    if (!pairingInfo || !signedPairingToken) return '';
    return JSON.stringify({
      mode: 'LAN',
      url: selectedLanUrl || pairingInfo.primary_lan_url,
      vpsUrl: String(vpsUrlInput || '').trim(),
      token: signedPairingToken,
      shopId: pairingInfo.shop_id || '',
      shopName: pairingInfo.shop_name || 'CyclePro Shop',
      roleScope: unlockedScope || roleScope,
      pairedRole: unlockedScope || roleScope,
    });
  }, [pairingInfo, selectedLanUrl, vpsUrlInput, signedPairingToken, unlockedScope, roleScope]);

  const handleGenerateQr = async (nextScope = roleScope) => {
    if (!ownerPassword.trim()) {
      setError('Enter your Owner password to unlock & generate a pairing QR.');
      return;
    }
    setGeneratingQr(true);
    setError('');
    try {
      const { data } = await apiClient.post('/mobile/pairing-qr', {
        owner_password: ownerPassword,
        role_scope: nextScope,
        lan_url: selectedLanUrl || pairingInfo?.primary_lan_url || '',
      });
      setSignedPairingToken(data.pairing_token || '');
      setUnlockedScope(data.role_scope || nextScope);
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to verify Owner password');
    } finally {
      setGeneratingQr(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!qrPayload) {
      setQrDataUrl('');
      return () => {
        active = false;
      };
    }
    QRCode.toDataURL(qrPayload, {
      width: 220,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrPayload]);

  const handleCopyUrl = async () => {
    if (!selectedLanUrl) return;
    try {
      await navigator.clipboard.writeText(selectedLanUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRevoke = async (deviceId) => {
    if (!isOwner || !deviceId) return;
    if (!window.confirm('Revoke this mobile device? It will need to sign in again.')) return;
    setRevokingId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/revoke', { device_id: deviceId });
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to revoke device');
    } finally {
      setRevokingId('');
    }
  };

  const handleApprove = async (deviceId) => {
    if (!isOwner || !deviceId) return;
    setActioningId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/approve', { device_id: deviceId });
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to approve device');
    } finally {
      setActioningId('');
    }
  };

  const handleReject = async (deviceId) => {
    if (!isOwner || !deviceId) return;
    if (!window.confirm('Reject this mobile login request?')) return;
    setActioningId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/reject', { device_id: deviceId });
      await loadData();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to reject device');
    } finally {
      setActioningId('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Pairing QR Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-5 h-5 text-[#0F3D91]" />
            <div>
              <h2 className="text-base font-bold text-slate-900">Mobile App Pairing & Sync</h2>
              <p className="text-xs text-slate-500">
                Pair CyclePro Mobile Companion over Shop Wi-Fi (LAN) or Cloud VPS HTTPS.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        {!isOwner ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-2.5 text-xs text-amber-900">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <span>Only the Shop Owner can view the Pairing QR code, edit the Cloud VPS URL, or revoke mobile devices.</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* QR Code Box with Owner Password Gate + Role-Scoped QR */}
            <div className="md:col-span-5 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center space-y-3">
              <div className="w-full flex rounded-lg border border-slate-200 bg-white p-1 text-xs font-semibold">
                {[
                  ['OWNER', 'Owner QR (Full)'],
                  ['EMPLOYEE', 'Staff QR (Restricted)'],
                ].map(([sc, label]) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => {
                      setRoleScope(sc);
                      if (ownerPassword.trim() && signedPairingToken) {
                        handleGenerateQr(sc);
                      } else {
                        setSignedPairingToken('');
                        setUnlockedScope('');
                      }
                    }}
                    className={`flex-1 rounded-md py-1.5 px-2 cursor-pointer transition ${
                      roleScope === sc
                        ? sc === 'OWNER'
                          ? 'bg-[#0F3D91] text-white'
                          : 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="w-full flex items-center gap-2">
                <input
                  type="password"
                  value={ownerPassword}
                  onChange={(e) => setOwnerPassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleGenerateQr(roleScope);
                    }
                  }}
                  placeholder="Enter Owner Password to unlock QR"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={generatingQr}
                  onClick={() => handleGenerateQr(roleScope)}
                  className="rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3174] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {generatingQr ? 'Verifying...' : signedPairingToken ? 'Regenerate' : 'Generate QR'}
                </button>
              </div>

              {qrDataUrl ? (
                <>
                  <img
                    src={qrDataUrl}
                    alt="CyclePro Mobile Pairing QR"
                    className="w-48 h-48 rounded-lg border border-slate-200 bg-white p-2"
                  />
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      unlockedScope === 'EMPLOYEE'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-blue-100 text-[#0F3D91]'
                    }`}
                  >
                    {unlockedScope === 'EMPLOYEE'
                      ? 'STAFF QR — Employee Restricted Access'
                      : 'OWNER QR — Full Shop Access'}
                  </span>
                </>
              ) : (
                <div className="w-48 h-48 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center p-4 text-xs text-slate-400">
                  <span>{generatingQr ? 'Generating QR...' : 'Enter Owner Password above to generate Pairing QR'}</span>
                </div>
              )}
              <p className="text-[11px] font-semibold text-slate-700">
                Scan in Mobile App → Instant Role-Scoped Login
              </p>
              {pairingInfo?.shop_code && (
                <p className="text-[11px] text-slate-500">
                  Shop: {pairingInfo.shop_name} ({pairingInfo.shop_code})
                </p>
              )}
            </div>

            {/* LAN & VPS Controls */}
            <div className="md:col-span-7 space-y-4">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                  <Wifi className="w-3.5 h-3.5 text-[#0F3D91]" />
                  Option A: Shop Wi-Fi LAN URL
                </label>

                {Array.isArray(pairingInfo?.interfaces) && pairingInfo.interfaces.length > 1 && (
                  <select
                    value={selectedLanUrl}
                    onChange={(e) => setSelectedLanUrl(e.target.value)}
                    className="w-full mb-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
                  >
                    {pairingInfo.interfaces.map((iface) => {
                      const url = `http://${iface.ip}:${pairingInfo.port}`;
                      return (
                        <option key={`${iface.interface}-${iface.ip}`} value={url}>
                          {iface.interface}: {url}
                        </option>
                      );
                    })}
                  </select>
                )}

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={selectedLanUrl || ''}
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    disabled={!selectedLanUrl}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy URL'}
                  </button>
                </div>

                <p className="mt-2 rounded-lg bg-blue-50/70 border border-blue-100 px-3 py-2 text-[11px] text-slate-600 leading-relaxed">
                  Keep PC &amp; Phone on the same Wi-Fi. Set a static local IP in router settings &amp; allow this port ({pairingInfo?.port || 5055}) on Windows Private Firewall.
                </p>
              </div>

              <div className="border-t border-slate-200 pt-3">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1.5">
                  <Globe className="w-3.5 h-3.5 text-[#0F3D91]" />
                  Option B: Cloud VPS HTTPS URL (Optional)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    placeholder="https://erp.yourshop.in"
                    value={vpsUrlInput}
                    disabled={!canManage}
                    onChange={(e) => setVpsUrlInput(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-800"
                  />
                  <button
                    type="button"
                    disabled={!canManage || saving}
                    onClick={() => onSaveVpsUrl?.(vpsUrlInput.trim())}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3174] disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save VPS URL
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Active Mobile Devices List */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Paired Mobile &amp; Companion Devices</h3>
            <p className="text-xs text-slate-500">
              Active sessions authenticated against this shop. Revoking immediately blocks sync tokens on next check.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
            {devices.length} Device{devices.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Device Name</th>
                <th className="px-3 py-2.5">User &amp; Role</th>
                <th className="px-3 py-2.5">IP Address</th>
                <th className="px-3 py-2.5">Last Seen</th>
                <th className="px-3 py-2.5">Status</th>
                {isOwner && <th className="px-3 py-2.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {devices.length === 0 ? (
                <tr>
                  <td colSpan={isOwner ? 6 : 5} className="px-3 py-6 text-center text-slate-500">
                    No mobile devices paired yet. Scan the QR code above from CyclePro Mobile App.
                  </td>
                </tr>
              ) : (
                devices.map((d) => (
                  <tr key={d.id}>
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      {d.device_name || 'Mobile Device'}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      <span>{d.user_name || 'Staff'}</span>{' '}
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {d.role_name || 'STAFF'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{d.ip_address || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {d.last_login_at ? new Date(d.last_login_at).toLocaleString() : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          d.approval_status === 'PENDING'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : d.approval_status === 'REJECTED'
                            ? 'bg-rose-50 text-rose-700'
                            : d.is_active
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {d.approval_status === 'PENDING'
                          ? 'Pending Approval'
                          : d.approval_status === 'REJECTED'
                          ? 'Rejected'
                          : d.is_active
                          ? 'Active'
                          : 'Revoked'}
                      </span>
                    </td>
                    {isOwner && (
                      <td className="px-3 py-2.5 text-right">
                        {d.approval_status === 'PENDING' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={actioningId === d.id}
                              onClick={() => handleApprove(d.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              {actioningId === d.id ? '...' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              disabled={actioningId === d.id}
                              onClick={() => handleReject(d.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              Reject
                            </button>
                          </div>
                        ) : d.is_active ? (
                          <button
                            type="button"
                            disabled={revokingId === d.id}
                            onClick={() => handleRevoke(d.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            {revokingId === d.id ? 'Revoking...' : 'Revoke'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-400">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
