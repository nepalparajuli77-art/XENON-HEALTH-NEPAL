import React, { useState, useEffect } from 'react';
import {
  Calendar as CalendarIcon,
  Clock,
  Video,
  ExternalLink,
  RefreshCw,
  Plus,
  CheckCircle2,
  AlertCircle,
  Building2,
  User,
  ShieldCheck,
  CalendarCheck
} from 'lucide-react';
import { Appointment, Language } from '../types';
import {
  listUpcomingCalendarEvents,
  createCalendarAppointmentEvent,
  GoogleCalendarEvent
} from '../services/calendarService';
import { getCachedAccessToken, googleSignIn } from '../lib/firebase';
import { triggerHaptic } from '../utils/haptics';

interface GoogleCalendarViewProps {
  appointments: Appointment[];
  language: Language;
  onOpenVideoRoom: (apt: Appointment) => void;
  onUpdateAppointment?: (apt: Appointment) => void;
}

export const GoogleCalendarView: React.FC<GoogleCalendarViewProps> = ({
  appointments,
  language,
  onOpenVideoRoom,
  onUpdateAppointment
}) => {
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState<boolean>(Boolean(getCachedAccessToken()));
  const [isConnecting, setIsConnecting] = useState(false);
  const [syncingAptId, setSyncingAptId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const fetchEvents = async (silent: boolean = false) => {
    if (!silent) setIsLoading(true);
    setError(null);
    try {
      const res = await listUpcomingCalendarEvents(15);
      if (res.success) {
        setEvents(res.events);
        setIsConnected(true);
      } else {
        if (res.error?.includes('authentication required') || res.error?.includes('401')) {
          setIsConnected(false);
        } else {
          setError(res.error || 'Failed to fetch Google Calendar events.');
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Error communicating with Google Calendar.');
    } finally {
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    if (getCachedAccessToken()) {
      fetchEvents();
    }
  }, []);

  const handleConnectGoogle = async () => {
    try {
      setIsConnecting(true);
      setError(null);
      const res = await googleSignIn();
      if (res?.accessToken) {
        setIsConnected(true);
        triggerHaptic('success');
        setStatusMessage('Google Calendar connected successfully!');
        fetchEvents(false);
        setTimeout(() => setStatusMessage(null), 4000);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not connect Google account.');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleSyncAppointment = async (apt: Appointment) => {
    try {
      setSyncingAptId(apt.id);
      triggerHaptic('light');
      const res = await createCalendarAppointmentEvent(apt);
      if (res.success && res.eventId) {
        triggerHaptic('success');
        setStatusMessage(`Appointment with Dr. ${apt.doctor_name} synced to Google Calendar!`);
        setTimeout(() => setStatusMessage(null), 4000);

        const updatedApt: Appointment = {
          ...apt,
          google_calendar_event_id: res.eventId,
          google_calendar_link: res.htmlLink || `https://calendar.google.com/calendar/u/0/r/eventedit/${res.eventId}`
        };

        if (onUpdateAppointment) {
          onUpdateAppointment(updatedApt);
        }

        // Save to backend
        fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedApt)
        }).catch(() => {});

        // Refresh calendar events
        fetchEvents(true);
      } else {
        setError(res.error || 'Failed to sync appointment with Google Calendar.');
      }
    } catch (err: any) {
      setError(err?.message || 'Error syncing appointment.');
    } finally {
      setSyncingAptId(null);
    }
  };

  const handleSyncAll = async () => {
    const unsynced = appointments.filter((a) => a.status !== 'Cancelled' && !a.google_calendar_event_id);
    if (unsynced.length === 0) {
      setStatusMessage('All active appointments are already synchronized with Google Calendar.');
      setTimeout(() => setStatusMessage(null), 4000);
      return;
    }

    setIsLoading(true);
    let successCount = 0;
    for (const apt of unsynced) {
      const res = await createCalendarAppointmentEvent(apt);
      if (res.success && res.eventId) {
        successCount++;
        const updatedApt: Appointment = {
          ...apt,
          google_calendar_event_id: res.eventId,
          google_calendar_link: res.htmlLink
        };
        if (onUpdateAppointment) onUpdateAppointment(updatedApt);
        fetch('/api/appointments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(updatedApt)
        }).catch(() => {});
      }
    }
    setIsLoading(false);
    setStatusMessage(`Successfully synced ${successCount} consultation(s) to Google Calendar.`);
    setTimeout(() => setStatusMessage(null), 4000);
    fetchEvents(false);
  };

  const formatEventDate = (dtStr?: string) => {
    if (!dtStr) return 'Scheduled';
    try {
      const d = new Date(dtStr);
      return d.toLocaleString(language === 'np' ? 'ne-NP' : 'en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dtStr;
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Banner Card */}
      <div className="p-6 rounded-3xl bg-linear-to-r from-blue-900 to-indigo-950 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-8 -translate-y-8 w-48 h-48 bg-blue-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-xs font-bold">
              <CalendarCheck className="w-3.5 h-3.5 text-blue-400" />
              <span>Google Calendar Live Sync (v3 API)</span>
            </div>
            <h2 className="text-xl font-black tracking-tight">
              {language === 'np' ? 'गुगल क्यालेन्डर टेलिमेडिसिन सिङ्क' : 'Google Calendar Telemedicine Integration'}
            </h2>
            <p className="text-xs text-blue-200/80 max-w-xl leading-relaxed">
              {language === 'np'
                ? 'तपाईंका सबै विशेषज्ञ परामर्शहरू सिधै गुगल क्यालेन्डरमा तालिकाबद्ध हुन्छन्। समयमै रिमाइन्डर र भिडियो लिङ्क प्राप्त गर्नुहोस्।'
                : 'Automatically schedule telehealth consultations, receive 30-min reminders with encrypted video room links, and view your schedule live.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isConnected ? (
              <>
                <button
                  onClick={() => fetchEvents(false)}
                  disabled={isLoading}
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-md transition-all cursor-pointer border border-white/10"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{language === 'np' ? 'ताजा गर्नुहोस्' : 'Refresh'}</span>
                </button>

                <button
                  onClick={handleSyncAll}
                  disabled={isLoading}
                  className="px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{language === 'np' ? 'सबै सिङ्क गर्नुहोस्' : 'Sync All Appointments'}</span>
                </button>

                <a
                  href="https://calendar.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 backdrop-blur-md transition-all border border-white/10"
                >
                  <span>Google Calendar</span>
                  <ExternalLink className="w-3 h-3 text-blue-300" />
                </a>
              </>
            ) : (
              <button
                onClick={handleConnectGoogle}
                disabled={isConnecting}
                className="px-5 py-2.5 rounded-xl bg-white text-slate-900 hover:bg-blue-50 font-bold text-xs flex items-center gap-2 shadow-lg transition-all cursor-pointer"
              >
                <CalendarIcon className="w-4 h-4 text-blue-600" />
                <span>{isConnecting ? 'Connecting...' : 'Connect Google Calendar'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Status Toast Banner */}
        {statusMessage && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-2 animate-fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {error && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-bold flex items-center gap-2 animate-fade-in">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Main Grid: Consultations to Sync & Live Calendar Events */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (6 cols): Hospital Consultations to Sync */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between pb-1">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-blue-600" />
              <span>{language === 'np' ? 'तपाईंका परामर्शहरू' : 'Hospital Consultations'}</span>
            </h3>
            <span className="text-[11px] font-bold text-slate-500">
              {appointments.length} Total
            </span>
          </div>

          {appointments.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <CalendarIcon className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No scheduled appointments</p>
              <p className="text-[11px] text-slate-500 mt-1">Book a consultation with specialist doctors to sync to Google Calendar.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {appointments.map((apt) => {
                const isSynced = Boolean(apt.google_calendar_event_id);
                const isSyncing = syncingAptId === apt.id;

                return (
                  <div
                    key={apt.id}
                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs hover:border-blue-300 dark:hover:border-blue-800 transition-all space-y-3"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-mono font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded-md">
                            #{apt.id.toUpperCase()}
                          </span>
                          <span className="text-[11px] font-bold text-slate-500">
                            {apt.date} • {apt.time}
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-1">
                          Dr. {apt.doctor_name}
                        </h4>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {apt.specialty} • {apt.hospital}
                        </p>
                      </div>

                      <span
                        className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full uppercase tracking-wider ${
                          apt.status === 'Confirmed'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : apt.status === 'Completed'
                            ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {apt.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      {isSynced ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Synced to Google Calendar</span>
                          </span>
                          {apt.google_calendar_link && (
                            <a
                              href={apt.google_calendar_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 flex items-center gap-0.5 underline"
                            >
                              <span>View</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Not yet added to Google Calendar
                        </span>
                      )}

                      <div className="flex items-center gap-2">
                        {apt.meeting_link && apt.status === 'Confirmed' && (
                          <button
                            onClick={() => onOpenVideoRoom(apt)}
                            className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-bold text-[11px] flex items-center gap-1 hover:bg-slate-800 cursor-pointer"
                          >
                            <Video className="w-3 h-3" />
                            <span>Room</span>
                          </button>
                        )}

                        <button
                          onClick={() => handleSyncAppointment(apt)}
                          disabled={isSyncing}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                            isSynced
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                              : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                          }`}
                        >
                          <CalendarIcon className="w-3 h-3" />
                          <span>{isSyncing ? 'Syncing...' : isSynced ? 'Re-sync' : 'Sync to Calendar'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column (6 cols): Live Google Calendar Feed */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex items-center justify-between pb-1">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarCheck className="w-4 h-4 text-emerald-600" />
              <span>{language === 'np' ? 'गुगल क्यालेन्डरमा आगामी घटनाहरू' : 'Upcoming on Your Google Calendar'}</span>
            </h3>
            <span className="text-[11px] font-bold text-slate-500">
              {events.length} Events
            </span>
          </div>

          {!isConnected ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <CalendarIcon className="w-10 h-10 text-blue-500 mx-auto" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Connect Google Calendar
              </h4>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Authorize your Google account to automatically synchronize consultations and see your real-time schedule.
              </p>
              <button
                onClick={handleConnectGoogle}
                disabled={isConnecting}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
              >
                {isConnecting ? 'Authorizing...' : 'Authorize Google Calendar'}
              </button>
            </div>
          ) : isLoading ? (
            <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <RefreshCw className="w-6 h-6 text-blue-600 animate-spin mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-400">Loading events from Google Calendar...</p>
            </div>
          ) : events.length === 0 ? (
            <div className="p-8 text-center rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <CalendarIcon className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300">No upcoming events found</p>
              <p className="text-[11px] text-slate-500 mt-1">Use "Sync to Calendar" on any consultation on the left to add it immediately.</p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[560px] overflow-y-auto pr-1">
              {events.map((ev) => {
                const isTelehealth = ev.summary?.includes('Xenon Health') || ev.summary?.includes('Consultation');
                const startStr = ev.start?.dateTime || ev.start?.date;

                return (
                  <div
                    key={ev.id}
                    className={`p-4 rounded-2xl border transition-all ${
                      isTelehealth
                        ? 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/60 shadow-xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        {isTelehealth && (
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/60 px-2 py-0.5 rounded-md inline-block mb-1">
                            🏥 Xenon Telehealth Event
                          </span>
                        )}
                        <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                          {ev.summary || 'Scheduled Calendar Event'}
                        </h4>
                        <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatEventDate(startStr)}</span>
                        </div>
                        {ev.location && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-1">
                            📍 {ev.location}
                          </p>
                        )}
                      </div>

                      {ev.htmlLink && (
                        <a
                          href={ev.htmlLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-2 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
                          title="Open in Google Calendar"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
