import { CalDAVError, AuthenticationError, NotFoundError, ConflictError } from './errors'
import { buildCalendarQuery } from './xml-builder'
import { parseEvents } from './xml-parser'
import {
  parseICS,
  generateICS,
  updateEventICS,
  generateUID,
  addExceptionToICS,
  updateSeriesICS
} from './ics-utils'
import { authenticatedFetch } from './auth'
import type { CalendarEvent, EventFormData, DateRange } from '../types/calendar'

async function report(url: string, body: string): Promise<string> {
  const response = await authenticatedFetch(url, {
    method: 'REPORT',
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      Depth: '1'
    },
    body
  })

  if (response.status === 401) {
    throw new AuthenticationError()
  }
  if (response.status === 404) {
    throw new NotFoundError(`Calendar not found: ${url}`)
  }
  if (!response.ok && response.status !== 207) {
    throw new CalDAVError(`REPORT failed: ${response.statusText}`, response.status)
  }

  return response.text()
}

export async function fetchEvents(
  calendarHref: string,
  range: DateRange
): Promise<CalendarEvent[]> {
  const xml = await report(calendarHref, buildCalendarQuery(range.start, range.end))
  const eventData = parseEvents(xml)

  const events: CalendarEvent[] = []
  for (const data of eventData) {
    // Reconstruct href using the requested calendarHref to ensure shared mapped paths are preserved
    const filename = data.href.substring(data.href.lastIndexOf('/') + 1)
    const fixedHref = calendarHref.endsWith('/')
      ? `${calendarHref}${filename}`
      : `${calendarHref}/${filename}`

    const parsed = parseICS(data.calendarData, fixedHref, data.etag, range)
    events.push(...parsed)
  }

  return events
}

export async function createEvent(formData: EventFormData): Promise<CalendarEvent> {
  const uid = formData.uid || generateUID()
  const icsData = generateICS({ ...formData, uid })
  const baseHref = formData.calendarHref.endsWith('/')
    ? formData.calendarHref
    : `${formData.calendarHref}/`
  const eventHref = `${baseHref}${uid}.ics`

  const response = await authenticatedFetch(eventHref, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'If-None-Match': '*'
    },
    body: icsData
  })

  if (response.status === 401) {
    throw new AuthenticationError()
  }
  if (response.status === 412) {
    throw new ConflictError('Event already exists')
  }
  if (!response.ok && response.status !== 201) {
    throw new CalDAVError(`Failed to create event: ${response.statusText}`, response.status)
  }

  const etag = response.headers.get('ETag')?.replace(/"/g, '') || ''
  const parsed = parseICS(icsData, eventHref, etag)
  if (parsed.length > 0) {
    return parsed[0]
  }

  return {
    uid,
    calendarHref: baseHref,
    href: eventHref,
    etag,
    summary: formData.summary,
    start: formData.start,
    end: formData.end,
    allDay: formData.allDay,
    description: formData.description || undefined,
    location: formData.location || undefined,
    url: formData.url || undefined,
    categories: formData.categories,
    status: formData.status,
    transp: formData.transp,
    classification: formData.classification,
    timezone: formData.timezone,
    alarms: formData.alarms,
    icsData,
    isRecurring: !!formData.recurrence,
    rrule: undefined
  }
}

export async function updateEvent(
  event: CalendarEvent,
  formData: EventFormData
): Promise<CalendarEvent> {
  // Check if moving to a different calendar
  const normalizeHref = (h: string) => (h.endsWith('/') ? h : `${h}/`)
  if (
    formData.calendarHref &&
    normalizeHref(formData.calendarHref) !== normalizeHref(event.calendarHref)
  ) {
    return moveEvent(event, formData)
  }

  // Losslessly patch the existing ICS data to preserve unknown client properties
  const icsData = event.icsData
    ? updateEventICS(event.icsData, { ...formData, uid: event.uid })
    : generateICS({ ...formData, uid: event.uid })

  const response = await authenticatedFetch(event.href, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'If-Match': `"${event.etag}"`
    },
    body: icsData
  })

  if (response.status === 401) {
    throw new AuthenticationError()
  }
  if (response.status === 404) {
    throw new NotFoundError('Event not found')
  }
  if (response.status === 412) {
    throw new ConflictError('Event was modified by another client', event.etag)
  }
  if (!response.ok && response.status !== 204) {
    throw new CalDAVError(`Failed to update event: ${response.statusText}`, response.status)
  }

  const etag = response.headers.get('ETag')?.replace(/"/g, '') || event.etag

  return {
    ...event,
    summary: formData.summary,
    start: formData.start,
    end: formData.end,
    allDay: formData.allDay,
    description: formData.description || undefined,
    location: formData.location || undefined,
    url: formData.url || undefined,
    categories: formData.categories,
    status: formData.status,
    transp: formData.transp,
    classification: formData.classification,
    timezone: formData.timezone,
    alarms: formData.alarms,
    etag,
    icsData,
    isRecurring: !!formData.recurrence || event.isRecurring
  }
}

export async function moveEvent(
  event: CalendarEvent,
  formData: EventFormData
): Promise<CalendarEvent> {
  const icsData = event.icsData
    ? updateEventICS(event.icsData, { ...formData, uid: event.uid })
    : generateICS({ ...formData, uid: event.uid })

  const targetCal = formData.calendarHref.endsWith('/')
    ? formData.calendarHref
    : `${formData.calendarHref}/`
  const newHref = `${targetCal}${encodeURIComponent(event.uid)}.ics`

  const putResp = await authenticatedFetch(newHref, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8'
    },
    body: icsData
  })

  if (putResp.status === 401) throw new AuthenticationError()
  if (!putResp.ok && putResp.status !== 201 && putResp.status !== 204) {
    throw new CalDAVError(`Failed to move event: ${putResp.statusText}`, putResp.status)
  }

  const newEtag = putResp.headers.get('ETag')?.replace(/"/g, '') || ''

  // Delete from original calendar after successful PUT in destination
  await deleteEvent(event)

  return {
    ...event,
    calendarHref: targetCal,
    href: newHref,
    etag: newEtag,
    summary: formData.summary,
    start: formData.start,
    end: formData.end,
    allDay: formData.allDay,
    description: formData.description || undefined,
    location: formData.location || undefined,
    url: formData.url || undefined,
    categories: formData.categories,
    status: formData.status,
    transp: formData.transp,
    classification: formData.classification,
    timezone: formData.timezone,
    alarms: formData.alarms,
    icsData,
    isRecurring: !!formData.recurrence || event.isRecurring
  }
}

export async function deleteEvent(event: CalendarEvent): Promise<void> {
  const response = await authenticatedFetch(event.href, {
    method: 'DELETE',
    headers: {
      'If-Match': `"${event.etag}"`
    }
  })

  if (response.status === 401) {
    throw new AuthenticationError()
  }
  if (response.status === 404) {
    // Already deleted, consider success
    return
  }
  if (response.status === 412) {
    throw new ConflictError('Event was modified by another client')
  }
  if (!response.ok && response.status !== 204) {
    throw new CalDAVError(`Failed to delete event: ${response.statusText}`, response.status)
  }
}

export async function updateEventOccurrence(
  event: CalendarEvent,
  recurrenceId: string,
  formData: EventFormData
): Promise<void> {
  const updatedICS = addExceptionToICS(event.icsData, recurrenceId, formData)

  const response = await authenticatedFetch(event.href, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'If-Match': `"${event.etag}"`
    },
    body: updatedICS
  })

  if (response.status === 401) throw new AuthenticationError()
  if (response.status === 412)
    throw new ConflictError('Event was modified by another client', event.etag)
  if (!response.ok && response.status !== 204) {
    throw new CalDAVError(`Failed to update occurrence: ${response.statusText}`, response.status)
  }
}

export async function deleteEventOccurrence(
  event: CalendarEvent,
  recurrenceId: string
): Promise<void> {
  const updatedICS = addExceptionToICS(event.icsData, recurrenceId)

  const response = await authenticatedFetch(event.href, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'If-Match': `"${event.etag}"`
    },
    body: updatedICS
  })

  if (response.status === 401) throw new AuthenticationError()
  if (response.status === 412)
    throw new ConflictError('Event was modified by another client', event.etag)
  if (!response.ok && response.status !== 204) {
    throw new CalDAVError(`Failed to delete occurrence: ${response.statusText}`, response.status)
  }
}

export async function updateEventSeries(
  event: CalendarEvent,
  formData: EventFormData
): Promise<void> {
  const normalizeHref = (h: string) => (h.endsWith('/') ? h : `${h}/`)
  if (
    formData.calendarHref &&
    normalizeHref(formData.calendarHref) !== normalizeHref(event.calendarHref)
  ) {
    await moveEvent(event, formData)
    return
  }

  const updatedICS = updateSeriesICS(event.icsData, formData)

  const response = await authenticatedFetch(event.href, {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'If-Match': `"${event.etag}"`
    },
    body: updatedICS
  })

  if (response.status === 401) throw new AuthenticationError()
  if (response.status === 412)
    throw new ConflictError('Event was modified by another client', event.etag)
  if (!response.ok && response.status !== 204) {
    throw new CalDAVError(`Failed to update series: ${response.statusText}`, response.status)
  }
}

export async function fetchSingleEvent(href: string): Promise<CalendarEvent | null> {
  const response = await authenticatedFetch(href, {
    method: 'GET',
    headers: {
      Accept: 'text/calendar'
    }
  })

  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new CalDAVError(`Failed to fetch event: ${response.statusText}`, response.status)
  }

  const icsData = await response.text()
  const etag = response.headers.get('ETag')?.replace(/"/g, '') || ''

  const events = parseICS(icsData, href, etag)
  return events.length > 0 ? events[0] : null
}
