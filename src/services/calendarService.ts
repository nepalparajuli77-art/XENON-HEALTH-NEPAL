/**
 * Google Calendar API Service
 * Integrates Google Calendar v3 API (calendars/primary/events) for scheduling,
 * syncing, and managing telehealth consultations directly with patients' Google Calendar.
 */

import { Appointment } from '../types';
import { getCachedAccessToken, googleSignIn } from '../lib/firebase';

export interface GoogleCalendarEvent {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  location?: string;
  start: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
    timeZone?: string;
  };
  status?: string;
}

export interface CalendarOperationResult {
  success: boolean;
  eventId?: string;
  htmlLink?: string;
  error?: string;
}

/**
 * Parses appointment date & time strings into RFC 3339 datetime strings for Nepal (+05:45)
 */
export function formatAppointmentTimes(dateStr: string, timeStr: string, durationMinutes: number = 30): { startIso: string; endIso: string } {
  // Normalize date string (ensure YYYY-MM-DD format)
  let y = 2026, m = 11, d = 1;
  if (dateStr && dateStr.includes('-')) {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      y = parseInt(parts[0], 10) || 2026;
      m = parseInt(parts[1], 10) || 11;
      d = parseInt(parts[2], 10) || 1;
    }
  }

  // Parse time (e.g., "10:30 AM", "02:15 PM", "14:00")
  let hours = 10;
  let minutes = 0;

  if (timeStr) {
    const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
    if (match) {
      hours = parseInt(match[1], 10);
      minutes = parseInt(match[2], 10);
      const meridiem = match[3]?.toUpperCase();
      if (meridiem === 'PM' && hours < 12) {
        hours += 12;
      } else if (meridiem === 'AM' && hours === 12) {
        hours = 0;
      }
    }
  }

  const pad = (n: number) => n.toString().padStart(2, '0');

  // Start time in Nepal timezone (+05:45)
  const startIso = `${y}-${pad(m)}-${pad(d)}T${pad(hours)}:${pad(minutes)}:00+05:45`;

  // Calculate end time
  let endMinutes = minutes + durationMinutes;
  let endHours = hours;
  if (endMinutes >= 60) {
    endHours += Math.floor(endMinutes / 60);
    endMinutes = endMinutes % 60;
  }
  if (endHours >= 24) {
    endHours = 23;
    endMinutes = 59;
  }
  const endIso = `${y}-${pad(m)}-${pad(d)}T${pad(endHours)}:${pad(endMinutes)}:00+05:45`;

  return { startIso, endIso };
}

/**
 * Obtains a valid Google OAuth access token with Calendar scopes
 */
async function getCalendarAccessToken(overrideToken?: string): Promise<string> {
  if (overrideToken) return overrideToken;

  let token = getCachedAccessToken();
  if (!token) {
    const signResult = await googleSignIn();
    token = signResult?.accessToken || null;
  }

  if (!token) {
    throw new Error('Google Account authentication required with Google Calendar permissions.');
  }

  return token;
}

/**
 * Creates a consultation appointment event in the patient's primary Google Calendar
 */
export async function createCalendarAppointmentEvent(
  appointment: Appointment,
  overrideToken?: string
): Promise<CalendarOperationResult> {
  try {
    const token = await getCalendarAccessToken(overrideToken);
    const { startIso, endIso } = formatAppointmentTimes(appointment.date, appointment.time);

    const isVideo = appointment.type?.includes('Video') || appointment.meeting_link;
    const meetingUrl = appointment.meeting_link || `https://xenonhealth.org.np/room/${appointment.id}`;

    const summary = `🏥 Telehealth Consultation: Dr. ${appointment.doctor_name} — Xenon Health`;
    const description = [
      `XENON HEALTH TELEHEALTH CONSULTATION`,
      `====================================`,
      `Doctor: Dr. ${appointment.doctor_name} (${appointment.specialty})`,
      `Hospital / Clinic: ${appointment.hospital}`,
      `Appointment ID: #${appointment.id.toUpperCase()}`,
      `Date & Time: ${appointment.date} at ${appointment.time} (NPT)`,
      `Consultation Type: ${appointment.type || 'Encrypted Video Consultation'}`,
      isVideo ? `\nVideo Consultation Room Link:\n${meetingUrl}` : '',
      `\nChief Symptoms / Complaint:\n${appointment.symptoms || 'General OPD assessment and specialist review.'}`,
      `\nPre-Consultation Checklist:`,
      `• Have your recent lab investigations and medicine history ready`,
      `• Test your camera and audio line 5 minutes before scheduled slot`,
      `• Emergency Medevac Hotline: 102 (Kathmandu Emergency Desk)`,
      `\nOfficial Portal: https://xenonhealth.org.np`
    ].filter(Boolean).join('\n');

    const eventPayload = {
      summary,
      description,
      location: isVideo ? `Xenon Health Video Room (${meetingUrl})` : appointment.hospital,
      start: {
        dateTime: startIso,
        timeZone: 'Asia/Kathmandu'
      },
      end: {
        dateTime: endIso,
        timeZone: 'Asia/Kathmandu'
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 30 },
          { method: 'popup', minutes: 10 },
          { method: 'email', minutes: 60 }
        ]
      },
      colorId: '10' // Green / health accent in Google Calendar
    };

    const res = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(eventPayload)
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const errMsg = errJson?.error?.message || `Google Calendar API error (${res.status})`;
      console.warn('Google Calendar event creation notice:', errMsg);
      return { success: false, error: errMsg };
    }

    const data: GoogleCalendarEvent = await res.json();
    return {
      success: true,
      eventId: data.id,
      htmlLink: data.htmlLink
    };
  } catch (err: any) {
    console.warn('Calendar operation notice:', err);
    return {
      success: false,
      error: err?.message || 'Failed to sync with Google Calendar'
    };
  }
}

/**
 * Lists upcoming events from the patient's primary Google Calendar
 */
export async function listUpcomingCalendarEvents(
  maxResults: number = 10,
  overrideToken?: string
): Promise<{ success: boolean; events: GoogleCalendarEvent[]; error?: string }> {
  try {
    const token = await getCalendarAccessToken(overrideToken);
    const nowIso = new Date().toISOString();

    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/primary/events');
    url.searchParams.set('timeMin', nowIso);
    url.searchParams.set('singleEvents', 'true');
    url.searchParams.set('orderBy', 'startTime');
    url.searchParams.set('maxResults', maxResults.toString());

    const res = await fetch(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const errMsg = errJson?.error?.message || `Google Calendar API error (${res.status})`;
      return { success: false, events: [], error: errMsg };
    }

    const data = await res.json();
    return {
      success: true,
      events: data.items || []
    };
  } catch (err: any) {
    return {
      success: false,
      events: [],
      error: err?.message || 'Failed to list Google Calendar events'
    };
  }
}

/**
 * Deletes a scheduled consultation event from Google Calendar
 */
export async function deleteCalendarEvent(
  eventId: string,
  overrideToken?: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!eventId) return { success: false, error: 'Event ID required' };
    const token = await getCalendarAccessToken(overrideToken);

    const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (!res.ok && res.status !== 404 && res.status !== 410) {
      const errJson = await res.json().catch(() => ({}));
      return { success: false, error: errJson?.error?.message || `Calendar API error (${res.status})` };
    }

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to delete Calendar event' };
  }
}
