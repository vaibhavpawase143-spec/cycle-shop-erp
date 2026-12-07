import { useEffect, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Pin, Plus, Trash2, Megaphone, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatIndianDate } from '../../utils/formatters';

const PRIORITY_STYLE = {
  URGENT: 'bg-red-50 text-red-700 border-red-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  NORMAL: 'bg-blue-50 text-[#0F3D91] border-blue-200',
  LOW: 'bg-slate-100 text-slate-700 border-slate-200',
};

const EVENT_TYPE_BADGE = {
  PAYMENT_DUE: 'bg-red-50 text-red-700',
  GST_FILING: 'bg-purple-50 text-purple-700',
  LICENSE_RENEWAL: 'bg-amber-50 text-amber-800',
  HOLIDAY: 'bg-emerald-50 text-emerald-700',
  REMINDER: 'bg-blue-50 text-[#0F3D91]',
  OTHER: 'bg-slate-100 text-slate-700',
};

export default function NoticeCalendarPanel({ shopId }) {
  const [notices, setNotices] = useState([]);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  const [noticeModal, setNoticeModal] = useState(false);
  const [noticeForm, setNoticeForm] = useState({
    title: '',
    content: '',
    priority: 'NORMAL',
    is_pinned: false,
    expires_at: '',
  });

  const [eventModal, setEventModal] = useState(false);
  const [eventForm, setEventForm] = useState({
    title: '',
    event_type: 'REMINDER',
    event_date: new Date().toISOString().slice(0, 10),
    reminder_flag: true,
    notes: '',
  });

  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedDay, setSelectedDay] = useState(new Date().toISOString().slice(0, 10));

  async function fetchData() {
    if (!shopId) return;
    setLoading(true);
    try {
      const [nRes, eRes] = await Promise.all([
        apiClient.get('/dashboard/notices', { params: { shopId } }),
        apiClient.get('/dashboard/calendar', { params: { shopId } }),
      ]);
      setNotices(nRes.data.notices || []);
      setEvents(eRes.data.events || []);
    } catch (_err) {
      // Handled silently on initial empty load
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchData();
  }, [shopId]);

  async function handleCreateNotice(e) {
    e.preventDefault();
    try {
      await apiClient.post('/dashboard/notices', {
        shopId,
        ...noticeForm,
        expires_at: noticeForm.expires_at ? new Date(noticeForm.expires_at).toISOString() : null,
      });
      setNoticeModal(false);
      setNoticeForm({ title: '', content: '', priority: 'NORMAL', is_pinned: false, expires_at: '' });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to add notice');
    }
  }

  async function handleTogglePin(notice) {
    try {
      await apiClient.patch(`/dashboard/notices/${notice.id}`, {
        shopId,
        is_pinned: !notice.is_pinned,
      });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update notice');
    }
  }

  async function handleDeleteNotice(id) {
    try {
      await apiClient.delete(`/dashboard/notices/${id}`, { params: { shopId } });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete notice');
    }
  }

  async function handleCreateEvent(e) {
    e.preventDefault();
    try {
      await apiClient.post('/dashboard/calendar', { shopId, ...eventForm });
      setEventModal(false);
      setEventForm({
        title: '',
        event_type: 'REMINDER',
        event_date: selectedDay,
        reminder_flag: true,
        notes: '',
      });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to add calendar event');
    }
  }

  async function handleDeleteEvent(id) {
    try {
      await apiClient.delete(`/dashboard/calendar/${id}`, { params: { shopId } });
      fetchData();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to delete event');
    }
  }

  // Mini Calendar Grid Calculation
  const firstDayOfMonth = new Date(calMonth.year, calMonth.month, 1);
  const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
  const startOffset = firstDayOfMonth.getDay();
  const monthLabel = firstDayOfMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  const eventDatesSet = new Set(
    events.map((ev) => String(ev.event_date).slice(0, 10))
  );
  const selectedDayEvents = events.filter(
    (ev) => String(ev.event_date).slice(0, 10) === selectedDay
  );

  function shiftMonth(delta) {
    setCalMonth((prev) => {
      const next = new Date(prev.year, prev.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Notice Board (7 cols) */}
      <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Megaphone className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">Shop Notice Board</h3>
          </div>
          <button
            type="button"
            onClick={() => setNoticeModal(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Post Notice
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500">Loading notices...</p>
        ) : notices.length === 0 ? (
          <p className="text-xs text-slate-500 py-8 text-center">
            No notices posted yet. Pin important GST deadlines or staff announcements here.
          </p>
        ) : (
          <div className="space-y-3">
            {notices.map((n) => (
              <div
                key={n.id}
                className={`rounded-xl border p-3.5 transition ${
                  n.is_pinned ? 'border-[#0F3D91]/40 bg-blue-50/30' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {n.is_pinned && (
                        <span className="inline-flex items-center gap-1 rounded bg-[#0F3D91] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          <Pin className="w-2.5 h-2.5" /> Pinned
                        </span>
                      )}
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                          PRIORITY_STYLE[n.priority] || PRIORITY_STYLE.NORMAL
                        }`}
                      >
                        {n.priority}
                      </span>
                      <h4 className="text-xs font-bold text-slate-900">{n.title}</h4>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{n.content}</p>
                    <p className="text-[11px] text-slate-400">
                      Posted {formatIndianDate(n.created_at)}
                      {n.expires_at ? ` • Expires ${formatIndianDate(n.expires_at)}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      title={n.is_pinned ? 'Unpin notice' : 'Pin notice'}
                      onClick={() => handleTogglePin(n)}
                      className={`p-1.5 rounded-lg border cursor-pointer ${
                        n.is_pinned
                          ? 'border-[#0F3D91] bg-[#0F3D91]/10 text-[#0F3D91]'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-100'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Delete notice"
                      onClick={() => handleDeleteNotice(n.id)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Business Calendar (5 cols) */}
      <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">Business Calendar</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setEventForm((f) => ({ ...f, event_date: selectedDay }));
              setEventModal(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-2.5 py-1 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Event
          </button>
        </div>

        {/* Mini Month Calendar */}
        <div className="border border-slate-200 rounded-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1 rounded hover:bg-slate-100 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 text-slate-600" />
            </button>
            <span className="text-xs font-bold text-slate-800">{monthLabel}</span>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1 rounded hover:bg-slate-100 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4 text-slate-600" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-slate-400 mb-1">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {Array.from({ length: startOffset }).map((_, i) => (
              <div key={`empty-${i}`} className="h-7" />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const dayNum = idx + 1;
              const iso = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
              const isSelected = iso === selectedDay;
              const hasEvent = eventDatesSet.has(iso);

              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => setSelectedDay(iso)}
                  className={`h-7 rounded-lg text-xs font-medium relative flex items-center justify-center cursor-pointer transition ${
                    isSelected
                      ? 'bg-[#0F3D91] text-white font-bold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {dayNum}
                  {hasEvent && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full absolute bottom-0.5 ${
                        isSelected ? 'bg-amber-300' : 'bg-[#0F3D91]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day & Upcoming Events */}
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase text-slate-500">
            Events on {formatIndianDate(selectedDay)} ({selectedDayEvents.length})
          </p>
          {selectedDayEvents.length === 0 ? (
            <p className="text-xs text-slate-400">No events on selected date.</p>
          ) : (
            selectedDayEvents.map((ev) => (
              <div key={ev.id} className="rounded-lg border border-slate-200 p-2.5 flex items-start justify-between gap-2 text-xs">
                <div>
                  <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${EVENT_TYPE_BADGE[ev.event_type] || EVENT_TYPE_BADGE.OTHER}`}>
                    {ev.event_type.replace('_', ' ')}
                  </span>
                  <p className="font-semibold text-slate-900 mt-1">{ev.title}</p>
                  {ev.notes && <p className="text-[11px] text-slate-500">{ev.notes}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteEvent(ev.id)}
                  className="text-slate-400 hover:text-red-600 p-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}

          {events.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <p className="text-[11px] font-bold uppercase text-slate-500 mb-1.5">All Upcoming Events</p>
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {events.slice(0, 6).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between text-xs py-1 px-2 rounded bg-slate-50">
                    <span className="font-medium text-slate-800 truncate pr-2">{ev.title}</span>
                    <span className="text-[11px] text-slate-500 shrink-0">{formatIndianDate(ev.event_date)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Create Notice Modal */}
      {noticeModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateNotice} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Post Shop Notice</h4>
              <button type="button" onClick={() => setNoticeModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
              <input
                required
                value={noticeForm.title}
                onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F3D91] focus:outline-none"
                placeholder="e.g. GSTR-3B Verification Due"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Message</label>
              <textarea
                required
                rows={3}
                value={noticeForm.content}
                onChange={(e) => setNoticeForm({ ...noticeForm, content: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F3D91] focus:outline-none"
                placeholder="Write instructions for showroom staff..."
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                <select
                  value={noticeForm.priority}
                  onChange={(e) => setNoticeForm({ ...noticeForm, priority: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="LOW">LOW</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="URGENT">URGENT</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Expires On</label>
                <input
                  type="date"
                  value={noticeForm.expires_at}
                  onChange={(e) => setNoticeForm({ ...noticeForm, expires_at: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={noticeForm.is_pinned}
                onChange={(e) => setNoticeForm({ ...noticeForm, is_pinned: e.target.checked })}
              />
              Pin notice to top
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNoticeModal(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer">
                Publish Notice
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Calendar Event Modal */}
      {eventModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateEvent} className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Add Calendar Event</h4>
              <button type="button" onClick={() => setEventModal(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Event Title</label>
              <input
                required
                value={eventForm.title}
                onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-[#0F3D91] focus:outline-none"
                placeholder="e.g. Supplier Invoice Due"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Type</label>
                <select
                  value={eventForm.event_type}
                  onChange={(e) => setEventForm({ ...eventForm, event_type: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                >
                  <option value="PAYMENT_DUE">Payment Due</option>
                  <option value="GST_FILING">GST Filing</option>
                  <option value="LICENSE_RENEWAL">License Renewal</option>
                  <option value="HOLIDAY">Shop Holiday</option>
                  <option value="REMINDER">Reminder</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={eventForm.event_date}
                  onChange={(e) => setEventForm({ ...eventForm, event_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Notes</label>
              <textarea
                rows={2}
                value={eventForm.notes}
                onChange={(e) => setEventForm({ ...eventForm, notes: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={eventForm.reminder_flag}
                onChange={(e) => setEventForm({ ...eventForm, reminder_flag: e.target.checked })}
              />
              Show in Notification Bell reminders
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEventModal(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer">
                Save Event
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
