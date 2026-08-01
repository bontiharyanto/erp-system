/**
 * CalendarHelper — thin wrapper around Apps Script's CalendarApp / Calendar
 * built-in service (Phase 2i).
 *
 * The wrapper isolates every call site so CalendarService.gs can stay
 * business-logic pure and unit-testable. It ALSO cleans up the two
 * ergonomic pain points of the underlying SDK:
 *
 *   1. Calendar id persistence. The ERP owns one org-level calendar,
 *      resolved lazily from `Config.CALENDAR.CALENDAR_ID` (compile-time
 *      constant, usually blank) with a fallback to a ScriptProperties
 *      key of the same name. First-time bootstrap creates the calendar
 *      and writes the id back to ScriptProperties.
 *
 *   2. Date coercion. ERP records store dates as ISO strings; the SDK
 *      wants Date instances. `toDate` accepts both and emits Date.
 *
 * Every mutation catches SDK errors and rethrows with a stable
 * `CalendarHelperError` shape so the caller can decide whether to
 * mark the sync row Failed and retry on the nightly sweep.
 */

const CalendarHelper = (function () {
  const PROP_CALENDAR_ID = 'CALENDAR_ID';

  function getCalendarId() {
    if (Config.CALENDAR && Config.CALENDAR.CALENDAR_ID) {
      return Config.CALENDAR.CALENDAR_ID;
    }
    try {
      const prop = PropertiesService.getScriptProperties().getProperty(PROP_CALENDAR_ID);
      return prop || '';
    } catch (_) {
      return '';
    }
  }

  function setCalendarId(id) {
    PropertiesService.getScriptProperties().setProperty(PROP_CALENDAR_ID, String(id || ''));
  }

  /**
   * Return the org-level calendar, creating it if none has been bootstrapped.
   * @param {{ create?: boolean }=} opts
   * @returns {Calendar|null}
   */
  function getOrCreateCalendar(opts) {
    const flags = opts || {};
    const id = getCalendarId();
    if (id) {
      try {
        const cal = CalendarApp.getCalendarById(id);
        if (cal) return cal;
      } catch (_) {
        // Calendar was deleted or permissions dropped. Fall through and
        // recreate below if create=true.
      }
    }
    if (!flags.create) return null;
    const name = (Config.CALENDAR && Config.CALENDAR.CALENDAR_NAME)
      || (Config.COMPANY_NAME + ' ERP — Projects & Milestones');
    const cal = CalendarApp.createCalendar(name);
    try {
      cal.setDescription('Owned by ERP. Server-authoritative; manual edits '
        + 'to events created by the ERP will be overwritten on the next '
        + 'reconciliation. Personal reminders on invited-attendee copies '
        + 'are unaffected.');
    } catch (_) { /* description is best-effort */ }
    setCalendarId(cal.getId());
    return cal;
  }

  function calendarUrl(cal) {
    if (!cal) return '';
    try { return 'https://calendar.google.com/calendar/u/0/embed?src=' + encodeURIComponent(cal.getId()); }
    catch (_) { return ''; }
  }

  // ---------------------------------------------------------------
  // Date coercion
  // ---------------------------------------------------------------

  function toDate(v) {
    if (v instanceof Date) return v;
    if (v == null || v === '') return null;
    // ISO string (YYYY-MM-DD or full)
    const d = new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  function nextDay(d) {
    if (!(d instanceof Date)) return null;
    const out = new Date(d.getTime());
    out.setDate(out.getDate() + 1);
    return out;
  }

  /** Same-day at 00:00 in the script's timezone (Asia/Jakarta per manifest). */
  function startOfDay(d) {
    if (!(d instanceof Date)) return null;
    const s = new Date(d.getTime());
    s.setHours(0, 0, 0, 0);
    return s;
  }

  // ---------------------------------------------------------------
  // Event CRUD
  // ---------------------------------------------------------------

  /**
   * Create an all-day event.
   * @param {Calendar} cal
   * @param {{ title:string, startDate:Date|string, endDate:Date|string,
   *          description?:string, attendees?:string[], reminderMinutes?:number[],
   *          sendInvites?:boolean, location?:string }} opts
   * @returns {{ id:string, url:string, etag:string }}
   */
  function createAllDayEvent(cal, opts) {
    _assertOpts(cal, opts);
    const start = startOfDay(toDate(opts.startDate));
    const endInclusive = startOfDay(toDate(opts.endDate)) || start;
    // Google's all-day range treats endDate as exclusive; add one day.
    const endExclusive = nextDay(endInclusive);
    const eventOpts = _buildEventOpts(opts);
    let ev;
    try {
      ev = cal.createAllDayEvent(String(opts.title || ''), start, endExclusive, eventOpts);
    } catch (e) {
      throw _wrap(e, 'createAllDayEvent');
    }
    _applyReminders(ev, opts.reminderMinutes);
    return _readEvent(ev);
  }

  /**
   * Patch an existing event to match the desired shape. Idempotent — the
   * SDK short-circuits when values are equal.
   * @returns {{ id:string, url:string, etag:string }}
   */
  function updateAllDayEvent(cal, eventId, opts) {
    _assertOpts(cal, opts);
    let ev;
    try { ev = cal.getEventById(eventId); }
    catch (e) { throw _wrap(e, 'getEventById'); }
    if (!ev) throw new Error('Calendar event not found: ' + eventId);
    try {
      if (opts.title != null) ev.setTitle(String(opts.title));
      if (opts.description != null) ev.setDescription(String(opts.description));
      if (opts.location != null) ev.setLocation(String(opts.location));
      const start = startOfDay(toDate(opts.startDate));
      const endInclusive = startOfDay(toDate(opts.endDate)) || start;
      const endExclusive = nextDay(endInclusive);
      if (start && endExclusive) ev.setAllDayDates(start, endExclusive);
    } catch (e) {
      throw _wrap(e, 'update.core');
    }
    _syncAttendees(ev, opts.attendees, opts.sendInvites);
    _applyReminders(ev, opts.reminderMinutes);
    return _readEvent(ev);
  }

  function deleteEvent(cal, eventId) {
    if (!eventId) return false;
    let ev;
    try { ev = cal.getEventById(eventId); }
    catch (_) { return false; }
    if (!ev) return false;
    try { ev.deleteEvent(); return true; }
    catch (e) { throw _wrap(e, 'deleteEvent'); }
  }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function _buildEventOpts(opts) {
    const out = {};
    if (opts.description) out.description = String(opts.description);
    if (opts.location) out.location = String(opts.location);
    const attendees = _sanitizeAttendees(opts.attendees);
    if (attendees.length) {
      out.guests = attendees.join(',');
      out.sendInvites = opts.sendInvites === true;
    }
    return out;
  }

  function _sanitizeAttendees(list) {
    const cap = (Config.CALENDAR && Config.CALENDAR.MAX_ATTENDEES) || 25;
    if (!Array.isArray(list)) return [];
    const seen = {};
    const out = [];
    for (let i = 0; i < list.length && out.length < cap; i += 1) {
      const email = String(list[i] || '').trim().toLowerCase();
      if (!email) continue;
      if (!REGEX.EMAIL.test(email)) continue;
      if (seen[email]) continue;
      seen[email] = true;
      out.push(email);
    }
    return out;
  }

  function _syncAttendees(ev, list, sendInvites) {
    if (!Array.isArray(list)) return;
    const desired = _sanitizeAttendees(list);
    const desiredSet = {};
    desired.forEach(function (e) { desiredSet[e] = true; });
    let currentGuests = [];
    try { currentGuests = ev.getGuestList(true) || []; }
    catch (_) { currentGuests = []; }
    const currentSet = {};
    currentGuests.forEach(function (g) {
      try {
        const em = String(g.getEmail() || '').toLowerCase();
        if (em) currentSet[em] = true;
      } catch (_) { /* ignore */ }
    });
    Object.keys(currentSet).forEach(function (em) {
      if (!desiredSet[em]) {
        try { ev.removeGuest(em); } catch (_) { /* ignore */ }
      }
    });
    desired.forEach(function (em) {
      if (!currentSet[em]) {
        try {
          if (sendInvites === true) ev.addGuest(em);
          else ev.addGuest(em); // Apps Script doesn't expose per-guest sendInvites
        } catch (_) { /* ignore */ }
      }
    });
  }

  function _applyReminders(ev, minutesArr) {
    if (!Array.isArray(minutesArr)) return;
    try { ev.removeAllReminders(); }
    catch (_) { /* older sdk lacks the helper */ }
    minutesArr.forEach(function (m) {
      const n = Number(m);
      if (!isFinite(n) || n < 0) return;
      try { ev.addPopupReminder(n); }
      catch (_) { /* ignore individual failures */ }
    });
  }

  function _readEvent(ev) {
    if (!ev) return { id: '', url: '', etag: '' };
    let id = '';
    let etag = '';
    try { id = ev.getId(); } catch (_) { id = ''; }
    try {
      // getLastUpdated exists on CalendarEvent; use its ms epoch as a cheap etag.
      const upd = ev.getLastUpdated();
      etag = upd ? String(upd.getTime()) : '';
    } catch (_) { etag = ''; }
    let url = '';
    try {
      const raw = id.split('@')[0];
      url = 'https://calendar.google.com/calendar/u/0/r/eventedit/' + raw;
    } catch (_) { url = ''; }
    return { id: id, url: url, etag: etag };
  }

  function _assertOpts(cal, opts) {
    if (!cal) throw new Error('CalendarHelper: calendar is required.');
    if (!opts || !opts.title) throw new Error('CalendarHelper: title is required.');
    if (!opts.startDate) throw new Error('CalendarHelper: startDate is required.');
  }

  function _wrap(e, phase) {
    const err = new Error('CalendarHelper.' + phase + ': ' + String(e && e.message ? e.message : e));
    err.phase = phase;
    err.cause = e;
    return err;
  }

  return {
    getCalendarId: getCalendarId,
    setCalendarId: setCalendarId,
    getOrCreateCalendar: getOrCreateCalendar,
    calendarUrl: calendarUrl,
    createAllDayEvent: createAllDayEvent,
    updateAllDayEvent: updateAllDayEvent,
    deleteEvent: deleteEvent,
    toDate: toDate,
    startOfDay: startOfDay,
    nextDay: nextDay,
  };
})();
