import { useEffect, useState } from 'react';
import {
  FileText,
  Folder,
  RotateCcw,
  Trash2,
  Upload,
  AlertCircle,
  Download,
  X,
} from 'lucide-react';
import apiClient from '../../api/client';
import { formatIndianDate } from '../../utils/formatters';

const CATEGORIES = ['GST & Tax', 'Shop License', 'Bank & Loan', 'Supplier Agreements', 'Insurance', 'General'];

export default function DocumentsVaultPanel({ shopId }) {
  const [viewMode, setViewMode] = useState('active'); // 'active' | 'recycle'
  const [selectedFolder, setSelectedFolder] = useState('ALL');
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [form, setForm] = useState({
    category: 'GST & Tax',
    folder_path: '/GST & Tax',
    file_name: '',
    expiry_date: '',
    file_size: 0,
    file_content_base64: '',
  });

  async function fetchDocs() {
    if (!shopId) return;
    setLoading(true);
    try {
      const { data } = await apiClient.get('/dashboard/documents', {
        params: {
          shopId,
          deleted: viewMode === 'recycle' ? 'true' : 'false',
          folder: viewMode === 'active' && selectedFolder !== 'ALL' ? selectedFolder : undefined,
        },
      });
      setDocuments(data.documents || []);
    } catch (_err) {
      setDocuments([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchDocs();
  }, [shopId, viewMode, selectedFolder]);

  function handleFilePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        file_name: file.name,
        file_size: file.size,
        file_content_base64: String(reader.result || ''),
      }));
    };
    reader.readAsDataURL(file);
  }

  async function handleUpload(e) {
    e.preventDefault();
    if (!form.file_name.trim()) return;
    setUploading(true);
    try {
      await apiClient.post('/dashboard/documents', {
        shopId,
        ...form,
        expiry_date: form.expiry_date || null,
      });
      setUploadOpen(false);
      setForm({
        category: 'GST & Tax',
        folder_path: '/GST & Tax',
        file_name: '',
        expiry_date: '',
        file_size: 0,
        file_content_base64: '',
      });
      fetchDocs();
    } catch (err) {
      alert(err.response?.data?.error || 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleSoftDelete(id) {
    try {
      await apiClient.delete(`/dashboard/documents/${id}`, { params: { shopId } });
      fetchDocs();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete document');
    }
  }

  async function handleRestore(id) {
    try {
      await apiClient.post(`/dashboard/documents/${id}/restore`, null, { params: { shopId } });
      fetchDocs();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to restore document');
    }
  }

  async function handleDownload(doc) {
    try {
      const response = await apiClient.get(`/dashboard/documents/${doc.id}/download`, {
        params: { shopId },
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (_err) {
      alert('Preview/download not available for metadata-only record.');
    }
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">Shop Documents Vault</h3>
          <p className="text-xs text-slate-500">
            Versioned compliance files with expiry alerts &amp; 90-day recoverable Recycle Bin
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setViewMode('active')}
              className={`px-3 py-1 rounded-md cursor-pointer ${
                viewMode === 'active' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
              }`}
            >
              Active Files
            </button>
            <button
              type="button"
              onClick={() => setViewMode('recycle')}
              className={`px-3 py-1 rounded-md cursor-pointer flex items-center gap-1 ${
                viewMode === 'recycle' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              90-Day Recycle Bin
            </button>
          </div>

          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Document
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* Folders Sidebar */}
        {viewMode === 'active' && (
          <div className="md:col-span-3 border border-slate-200 rounded-xl p-3 space-y-1 bg-slate-50/50">
            <p className="text-[11px] font-bold uppercase text-slate-400 px-2 pb-1">Folders</p>
            <button
              type="button"
              onClick={() => setSelectedFolder('ALL')}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                selectedFolder === 'ALL' ? 'bg-[#0F3D91] text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              All Folders
            </button>
            {CATEGORIES.map((cat) => {
              const folder = `/${cat}`;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedFolder(folder)}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    selectedFolder === folder ? 'bg-[#0F3D91] text-white' : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Folder className="w-3.5 h-3.5" />
                  {cat}
                </button>
              );
            })}
          </div>
        )}

        {/* Documents Table */}
        <div className={viewMode === 'active' ? 'md:col-span-9' : 'md:col-span-12'}>
          {loading ? (
            <p className="text-xs text-slate-500 py-8 text-center">Loading documents...</p>
          ) : documents.length === 0 ? (
            <div className="border border-dashed border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
              {viewMode === 'recycle'
                ? 'Recycle Bin is empty. Soft-deleted documents stay recoverable for 90 days.'
                : 'No documents in this folder yet. Re-uploading the same filename automatically creates v2, v3, etc.'}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                  <tr>
                    <th className="py-2.5 px-3">File Name</th>
                    <th className="py-2.5 px-3">Category / Folder</th>
                    <th className="py-2.5 px-3">Version</th>
                    <th className="py-2.5 px-3">{viewMode === 'recycle' ? 'Auto-Purge In' : 'Expiry Status'}</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {documents.map((doc) => {
                    const daysToExp = doc.days_to_expiry;
                    const isExpired = daysToExp !== null && daysToExp < 0;
                    const isExpiringSoon = daysToExp !== null && daysToExp >= 0 && daysToExp <= 30;

                    return (
                      <tr key={doc.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            <FileText className="w-4 h-4 text-[#0F3D91] shrink-0" />
                            <div>
                              <p className="font-semibold text-slate-900">{doc.file_name}</p>
                              <p className="text-[11px] text-slate-400">
                                {Math.max(1, Math.round((doc.file_size || 0) / 1024))} KB &bull;{' '}
                                {formatIndianDate(doc.created_at)}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{doc.category}</td>
                        <td className="py-2.5 px-3">
                          <span className="rounded-full bg-blue-50 text-[#0F3D91] px-2 py-0.5 text-[11px] font-bold">
                            v{doc.version_no}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          {viewMode === 'recycle' ? (
                            <span className="rounded-full bg-amber-50 text-amber-800 px-2 py-0.5 text-[11px] font-semibold">
                              {doc.recycle_days_remaining ?? 90} day(s) left
                            </span>
                          ) : doc.expiry_date ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                isExpired
                                  ? 'bg-red-50 text-red-700'
                                  : isExpiringSoon
                                  ? 'bg-amber-50 text-amber-800'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {(isExpired || isExpiringSoon) && <AlertCircle className="w-3 h-3" />}
                              {isExpired
                                ? 'Expired'
                                : isExpiringSoon
                                ? `Expiring in ${daysToExp}d`
                                : formatIndianDate(doc.expiry_date)}
                            </span>
                          ) : (
                            <span className="text-slate-400">No expiry</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {viewMode === 'recycle' ? (
                            <button
                              type="button"
                              onClick={() => handleRestore(doc.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Restore
                            </button>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="Download"
                                onClick={() => handleDownload(doc)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                title="Move to 90-Day Recycle Bin"
                                onClick={() => handleSoftDelete(doc.id)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Upload Modal */}
      {uploadOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleUpload} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Upload Shop Document</h4>
              <button type="button" onClick={() => setUploadOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category &amp; Folder</label>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({ ...form, category: e.target.value, folder_path: `/${e.target.value}` })
                }
                className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Choose File (optional for metadata)</label>
              <input
                type="file"
                onChange={handleFilePick}
                className="w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#0F3D91]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">File Name</label>
              <input
                required
                value={form.file_name}
                onChange={(e) => setForm({ ...form, file_name: e.target.value })}
                placeholder="e.g. Shop_Act_License.pdf"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <p className="text-[11px] text-slate-400 mt-1">
                Uploading an existing file name in the same folder increments version automatically.
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date (Optional)</label>
              <input
                type="date"
                value={form.expiry_date}
                onChange={(e) => setForm({ ...form, expiry_date: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setUploadOpen(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading}
                className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
              >
                {uploading ? 'Saving...' : 'Upload & Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
