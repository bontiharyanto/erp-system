/**
 * ProjectIssueRepository — one row per issue raised against a project (Phase 2c).
 *
 * Issues are lightweight risk / bug / blocker / change-request records with a
 * simple 4-state lifecycle:
 *
 *   Open ─┬─ assign ─▶ Open (assignedTo set)
 *         └─ start   ─▶ InProgress ─ resolve ─▶ Resolved ─ close ─▶ Closed
 *                          │             │           │
 *                          └─ reopen ────┴───────────┴──▶ Open
 *
 * `escalated` (+ `escalatedAt` + `escalatedTo`) is orthogonal — driven by the
 * daily SLA sweep in ReminderService using `Config.ISSUE.SLA_DAYS_BY_PRIORITY`.
 *
 * `issueNumber` follows ISS-{year}-{seq}. Uniqueness enforced by the id
 * generator + a findByNumber lookup.
 *
 * `milestoneId` is optional; when set, the project-milestone detail surface
 * shows a related-issues badge.
 */

const ProjectIssueRepository = (function () {
  const base = new BaseRepository({
    sheetName: SHEETS.ISSUES,
    idPrefix: ID_PREFIX.ISSUE,
    columns: [
      'id', 'issueNumber',
      'projectId', 'milestoneId',
      'title', 'description',
      'category', 'priority', 'riskLevel',
      'status',
      'reportedBy', 'reportedAt',
      'assignedTo', 'assignedAt', 'assignedBy',
      'startedAt',
      'dueDate',
      'resolvedAt', 'resolvedBy', 'resolution',
      'closedAt', 'closedBy',
      'reopenedAt', 'reopenedBy', 'reopenReason',
      'rootCause', 'lessonsLearned',
      'escalated', 'escalatedAt', 'escalatedBy', 'escalatedTo', 'escalationReason',
      // Phase 3h — auto-escalation ladder. `escalationLevel` is the
      // current rung (Supervisor|PM|OM|Director|Terminal). `escalationDeadline`
      // is the ISO timestamp when the ladder worker will re-check.
      // `escalationChain` is a JSON audit trail: [{level,userId,assignedAt,
      // escalatedAt,reason}, ...].
      'escalationLevel', 'escalationDeadline', 'escalationChain',
      'tags', 'notes',
    ],
  });

  const CACHE_KEY_BY_ID = function (id) { return 'iss:byId:' + id; };
  const CACHE_KEY_BY_NUMBER = function (n) { return 'iss:byNumber:' + n; };
  const CACHE_KEY_BY_PROJECT = function (pid) { return 'iss:byProject:' + pid; };
  const CACHE_KEY_BY_MILESTONE = function (mid) { return 'iss:byMilestone:' + mid; };
  const CACHE_KEY_BY_ASSIGNEE = function (uid) { return 'iss:byAssignee:' + uid; };
  const CACHE_KEY_BY_REPORTER = function (uid) { return 'iss:byReporter:' + uid; };

  function findAll(opts) { return base.findAll(opts); }

  function findById(id) {
    if (!id) return null;
    const cached = CacheHelper.get(CACHE_KEY_BY_ID(id));
    if (cached) return cached;
    const rec = base.findById(id);
    if (rec) CacheHelper.put(CACHE_KEY_BY_ID(id), rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByNumber(number) {
    if (!number) return null;
    const key = CACHE_KEY_BY_NUMBER(number);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rec = base.findOneBy(function (e) { return e.issueNumber === number; });
    if (rec) CacheHelper.put(key, rec, Config.CACHE_TTL.LOOKUP);
    return rec;
  }

  function findByProject(projectId) {
    if (!projectId) return [];
    const key = CACHE_KEY_BY_PROJECT(projectId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.projectId === projectId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByMilestone(milestoneId) {
    if (!milestoneId) return [];
    const key = CACHE_KEY_BY_MILESTONE(milestoneId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.milestoneId === milestoneId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByAssignee(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_ASSIGNEE(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.assignedTo === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  function findByReporter(userId) {
    if (!userId) return [];
    const key = CACHE_KEY_BY_REPORTER(userId);
    const cached = CacheHelper.get(key);
    if (cached) return cached;
    const rows = base.findBy(function (e) { return e.reportedBy === userId; });
    CacheHelper.put(key, rows, Config.CACHE_TTL.LOOKUP);
    return rows;
  }

  /**
   * All open / in-progress issues — used by dashboards and the SLA sweep.
   * Excludes Resolved and Closed to keep the working-set small.
   */
  function findOpen() {
    return base.findBy(function (e) {
      return e.status === ISSUE_STATUS.OPEN ||
             e.status === ISSUE_STATUS.IN_PROGRESS;
    });
  }

  /**
   * Bulk fetch for a set of project IDs — used by DashboardService when
   * aggregating counts across a PM's portfolio.
   */
  function findByProjectIds(ids) {
    if (!ids || !ids.length) return [];
    const set = {};
    ids.forEach(function (id) { set[id] = true; });
    return base.findBy(function (e) { return !!set[e.projectId]; });
  }

  /** Caller must run inside LockHelper.withLock. */
  function insert(data, ctx) {
    const record = base.insert(
      Object.assign({}, data, {
        status: data.status || ISSUE_STATUS.OPEN,
        escalated: data.escalated === true,
        priority: data.priority || ISSUE_PRIORITY.MEDIUM,
        riskLevel: data.riskLevel || ISSUE_RISK_LEVEL.MEDIUM,
        category: data.category || ISSUE_CATEGORY.BUG,
      }),
      ctx
    );
    invalidate(record);
    return record;
  }

  function update(id, patch, ctx) {
    const clean = Object.assign({}, patch);
    if (clean.escalated !== undefined) clean.escalated = clean.escalated === true;
    const result = base.update(id, clean, ctx);
    invalidate(result.oldRecord);
    invalidate(result.newRecord);
    return result;
  }

  function softDelete(id, ctx) {
    const rec = base.softDelete(id, ctx);
    invalidate(rec);
    return rec;
  }

  function invalidate(record) {
    if (!record) return;
    CacheHelper.remove(CACHE_KEY_BY_ID(record.id));
    if (record.issueNumber) CacheHelper.remove(CACHE_KEY_BY_NUMBER(record.issueNumber));
    if (record.projectId) CacheHelper.remove(CACHE_KEY_BY_PROJECT(record.projectId));
    if (record.milestoneId) CacheHelper.remove(CACHE_KEY_BY_MILESTONE(record.milestoneId));
    if (record.assignedTo) CacheHelper.remove(CACHE_KEY_BY_ASSIGNEE(record.assignedTo));
    if (record.reportedBy) CacheHelper.remove(CACHE_KEY_BY_REPORTER(record.reportedBy));
  }

  return {
    findAll: findAll,
    findById: findById,
    findByNumber: findByNumber,
    findByProject: findByProject,
    findByMilestone: findByMilestone,
    findByAssignee: findByAssignee,
    findByReporter: findByReporter,
    findByProjectIds: findByProjectIds,
    findOpen: findOpen,
    insert: insert,
    update: update,
    softDelete: softDelete,
    invalidate: invalidate,
  };
})();
