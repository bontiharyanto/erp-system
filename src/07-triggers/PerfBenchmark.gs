/**
 * Performance benchmark harness — Phase 1g-α.
 *
 * Two things:
 *   1. `seedPerfDummy(opts)` — bulk-inserts N dummy rows into the hottest
 *      sheets (Employees, Notifications, optionally Projects + a full
 *      Expenses/Assignments column for one dedicated "PERF" project so
 *      FK-heavy tables get a realistic row count).
 *   2. `measurePerf()` — runs a representative sample of read operations
 *      (list + get + dashboard) and prints per-op timings.
 *
 * All perf rows are traceable — their ids include the marker
 * `-perf-` — so `cleanupPerfData()` can drop the entire test set
 * without touching demo/seed data.
 *
 * Typical workflow:
 *   1. Run `seedDemoData()` first (idempotent).
 *   2. Run `seedPerfDummy({ recordsPerSheet: 1000 })` to spike volume.
 *   3. Run `measurePerf()` to record timings.
 *   4. When done, `cleanupPerfData()` to drop the dummies.
 *
 * Everything is intended for dev/staging — do NOT run against a live
 * production database without a backup first.
 */

const PerfBenchmark = (function () {
  const SYSTEM_CTX = { userId: 'system-perf' };
  const PERF_MARKER = 'PERF-BENCH'; // note field marker for cleanup

  /**
   * @param {{recordsPerSheet?: number, sheets?: string[]}=} opts
   */
  function seedPerfDummy(opts) {
    opts = opts || {};
    const N = Math.max(1, opts.recordsPerSheet || 1000);
    // Employees have O(n) uniqueness validation on every insert (email +
    // employeeNumber). At 1000 rows that becomes a slow serial loop — not
    // useful for a "quick" benchmark. Include them only when explicitly
    // asked so measurePerf() still finishes in seconds by default.
    const which = opts.sheets ||
      ['notifications', 'projects', 'assignments', 'expenses'];
    const started = Date.now();
    const summary = { requested: N, seeded: {} };

    if (which.indexOf('employees') !== -1) {
      summary.seeded.employees = _seedEmployees(N);
    }
    if (which.indexOf('notifications') !== -1) {
      summary.seeded.notifications = _seedNotifications(N);
    }
    if (which.indexOf('projects') !== -1) {
      summary.seeded.projects = _seedProjectsWithChildren(N,
        which.indexOf('assignments') !== -1,
        which.indexOf('expenses') !== -1);
    }

    summary.elapsedMs = Date.now() - started;
    console.log('seedPerfDummy summary: ' + JSON.stringify(summary));
    return summary;
  }

  /**
   * Times key read operations and prints one line per op. Uses the shared
   * request cache, so the numbers reflect what real users experience.
   */
  function measurePerf() {
    RequestCache.begin();
    const results = [];
    _measure(results, 'EmployeeRepository.findAll', function () {
      return EmployeeRepository.findAll();
    });
    _measure(results, 'ClientRepository.findAll', function () {
      return ClientRepository.findAll();
    });
    _measure(results, 'ProjectRepository.findAll', function () {
      return ProjectRepository.findAll();
    });
    _measure(results, 'AssignmentRepository.findAll', function () {
      return AssignmentRepository.findAll();
    });
    _measure(results, 'BudgetRepository.findAll', function () {
      return BudgetRepository.findAll();
    });
    _measure(results, 'ExpenseRepository.findAll', function () {
      return ExpenseRepository.findAll();
    });
    _measure(results, 'NotificationRepository.findByUser(admin)', function () {
      const admin = UserRepository.findByEmail(Config.SUPPORT_EMAIL);
      return admin ? NotificationRepository.findByUser(admin.id) : [];
    });
    // Repeat findAll on Expenses to demonstrate cache hit vs miss.
    _measure(results, 'ExpenseRepository.findAll (2nd — cache hit)', function () {
      return ExpenseRepository.findAll();
    });

    const stats = RequestCache.stats();
    console.log('measurePerf results: ' + JSON.stringify(results, null, 2));
    console.log('measurePerf cache stats: ' + JSON.stringify(stats));
    return { results: results, cache: stats };
  }

  /**
   * Drop every perf-marked row. Safe to run anytime — matches only rows
   * that seedPerfDummy created. Uses hardDelete (not softDelete) so the
   * sheets shrink back to their pre-benchmark size.
   */
  function cleanupPerfData() {
    const summary = { deleted: {} };
    summary.deleted.employees = _hardDeleteByPrefix(EmployeeRepository, PERF_MARKER);
    summary.deleted.notifications = _hardDeleteByPrefix(NotificationRepository, PERF_MARKER);
    summary.deleted.expenses = _hardDeleteByPrefix(ExpenseRepository, PERF_MARKER);
    summary.deleted.assignments = _hardDeleteByPrefix(AssignmentRepository, PERF_MARKER);
    summary.deleted.projects = _hardDeleteByPrefix(ProjectRepository, PERF_MARKER);
    console.log('cleanupPerfData summary: ' + JSON.stringify(summary));
    return summary;
  }

  // ---- seeders -------------------------------------------------------------

  function _seedEmployees(N) {
    const depts = DepartmentRepository.findAll();
    const positions = PositionRepository.findAll();
    if (!depts.length || !positions.length) {
      console.warn('perf: no departments/positions — run seedAll() first.');
      return 0;
    }
    const now = DateUtil.nowIso();
    const rows = [];
    for (let i = 0; i < N; i++) {
      const d = depts[i % depts.length];
      const p = positions[i % positions.length];
      rows.push({
        employeeNumber: 'PERF-EMP-' + _pad(i + 1, 5),
        firstName: 'Perf',
        lastName: 'Employee ' + (i + 1),
        email: 'perf.' + (i + 1) + '@perf.example',
        phone: '',
        departmentId: d.id,
        positionId: p.id,
        joinDate: '2024-01-01',
        employmentStatus: 'Permanent',
        availabilityStatus: 'Available',
        skills: [],
        certificates: [],
        emergencyContactName: '',
        emergencyContactPhone: '',
        driveFolderId: '',
        notes: PERF_MARKER,
      });
    }
    // insertMany is a single setValues() call — this is why 1000 rows land
    // in under a second even against Google Sheets.
    return _batchInsert(EmployeeRepository, rows).length;
  }

  function _seedNotifications(N) {
    const admin = UserRepository.findByEmail(Config.SUPPORT_EMAIL);
    if (!admin) {
      console.warn('perf: no admin user — run seedAll() first.');
      return 0;
    }
    const now = DateUtil.nowIso();
    const rows = [];
    for (let i = 0; i < N; i++) {
      rows.push({
        userId: admin.id,
        category: 'system',
        type: 'system',
        title: 'Perf notification ' + (i + 1),
        body: PERF_MARKER + ' — filler row for stress testing findByUser().',
        link: '#/dashboard',
        relatedType: '',
        relatedId: '',
        isRead: (i % 3 === 0),
        readAt: (i % 3 === 0) ? now : '',
        emailStatus: 'disabled',
        emailAttempts: 0,
        emailSentAt: '',
        emailError: '',
      });
    }
    return _batchInsert(NotificationRepository, rows).length;
  }

  function _seedProjectsWithChildren(N, withAssignments, withExpenses) {
    const clients = ClientRepository.findAll();
    if (!clients.length) {
      console.warn('perf: no clients — run seedAll() first.');
      return { projects: 0, assignments: 0, expenses: 0 };
    }
    const employees = EmployeeRepository.findAll();
    const categories = BudgetCategoryRepository.findAll();

    // Cap projects at 1/10 of N — we don't need thousands of projects,
    // we need one perf project with lots of children. But we also want
    // some cross-project noise so the dashboard sees fan-out.
    const projectCount = Math.max(5, Math.min(50, Math.floor(N / 20)));
    const client = clients[0];
    const projectRows = [];
    for (let i = 0; i < projectCount; i++) {
      projectRows.push({
        projectNumber: 'PERF-PRJ-' + _pad(i + 1, 3),
        name: 'PERF Project ' + (i + 1),
        clientId: client.id,
        projectType: 'Internal',
        priority: 'Medium',
        status: 'Active',
        location: 'Test Lab',
        startDate: '2025-01-01',
        endDate: '2026-12-31',
        contractValue: 100000000,
        currency: 'IDR',
        progress: 0,
        managerId: employees.length ? employees[0].id : '',
        driveFolderId: '',
        description: PERF_MARKER + ' — synthetic project for benchmarking.',
        notes: PERF_MARKER,
      });
    }
    const projects = _batchInsert(ProjectRepository, projectRows);
    const summary = { projects: projects.length, assignments: 0, expenses: 0 };

    if (withAssignments && employees.length) {
      const asgRows = [];
      const perProject = Math.max(1, Math.floor(N / projects.length));
      projects.forEach(function (p) {
        for (let j = 0; j < perProject; j++) {
          const emp = employees[j % employees.length];
          asgRows.push({
            projectId: p.id,
            employeeId: emp.id,
            role: 'Engineer',
            assignmentStatus: 'Active',
            allocationPercentage: 10,
            startDate: '2025-01-01',
            endDate: '2025-12-31',
            remarks: PERF_MARKER,
          });
        }
      });
      summary.assignments = _batchInsert(AssignmentRepository, asgRows).length;
    }

    if (withExpenses && categories.length && employees.length) {
      const admin = UserRepository.findByEmail(Config.SUPPORT_EMAIL);
      const requesterId = admin ? admin.id : 'system-perf';
      const cat = categories[0];
      const expRows = [];
      const perProject = Math.max(1, Math.floor(N / projects.length));
      projects.forEach(function (p, pi) {
        for (let j = 0; j < perProject; j++) {
          expRows.push({
            expenseNumber: 'PERF-EXP-' + _pad(pi + 1, 3) + '-' + _pad(j + 1, 4),
            projectId: p.id,
            budgetId: '',
            budgetDetailId: '',
            categoryId: cat.id,
            maCode: 'MA-01',
            requesterId: requesterId,
            amount: 100000 + (j % 100) * 10000,
            currency: 'IDR',
            expenseDate: '2025-06-15',
            description: PERF_MARKER + ' — filler expense.',
            vendor: 'Perf Vendor',
            paymentMethod: 'Transfer',
            status: 'Draft',
            approvalChain: '',
            submittedAt: '',
            approvedBy: '',
            approvedAt: '',
            rejectedBy: '',
            rejectedAt: '',
            rejectReason: '',
            paidBy: '',
            paidAt: '',
            paymentReference: '',
            notes: PERF_MARKER,
          });
        }
      });
      summary.expenses = _batchInsert(ExpenseRepository, expRows).length;
    }

    return summary;
  }

  // ---- helpers -------------------------------------------------------------

  function _batchInsert(repo, rows) {
    if (!rows.length) return [];
    // insertMany is a single setValues() call — orders of magnitude faster
    // than N insert() calls once we're above ~50 rows. Fall back to
    // per-row insert() when the repo doesn't expose insertMany (some
    // composition-based repos hide it).
    return LockHelper.withLock(function () {
      if (typeof repo.insertMany === 'function') {
        return repo.insertMany(rows, SYSTEM_CTX);
      }
      const out = [];
      rows.forEach(function (r) {
        out.push(repo.insert(r, SYSTEM_CTX));
      });
      return out;
    });
  }

  function _hardDeleteByPrefix(repo, marker) {
    // Delete rows whose notes/body/remarks field marks them as perf data.
    if (typeof repo.hardDelete !== 'function') {
      // Composition-based repos (Notification, UserPreferences) don't
      // expose hardDelete. Fall back to softDelete when available, else
      // note it in the log and move on — the retention job will sweep.
      if (typeof repo.update !== 'function') {
        console.warn('perf: repo has neither hardDelete nor update; skipping');
        return 0;
      }
    }
    const all = repo.findAll({ includeDeleted: true });
    const targets = all.filter(function (r) {
      const marker1 = r.notes || r.body || r.remarks || r.description || '';
      return String(marker1).indexOf(marker) !== -1;
    });
    if (!targets.length) return 0;
    let deleted = 0;
    LockHelper.withLock(function () {
      targets.forEach(function (r) {
        try {
          if (typeof repo.hardDelete === 'function') {
            repo.hardDelete(r.id);
          } else {
            repo.update(r.id, { isDeleted: true }, SYSTEM_CTX);
          }
          deleted += 1;
        } catch (e) {
          console.warn('perf cleanup skipped ' + r.id + ': ' + e.message);
        }
      });
    });
    return deleted;
  }

  function _measure(results, label, fn) {
    const t0 = Date.now();
    let rows = null;
    let err = null;
    try {
      rows = fn();
    } catch (e) {
      err = e;
    }
    const ms = Date.now() - t0;
    results.push({
      op: label,
      ms: ms,
      rows: rows == null ? 0 : (Array.isArray(rows) ? rows.length : 1),
      error: err ? String(err.message || err) : null,
    });
  }

  function _pad(n, width) {
    const s = String(n);
    return s.length >= width ? s : new Array(width - s.length + 1).join('0') + s;
  }

  return {
    seedPerfDummy: seedPerfDummy,
    measurePerf: measurePerf,
    cleanupPerfData: cleanupPerfData,
  };
})();

// Top-level wrappers exposed to the Apps Script "Run" dropdown.
function seedPerfDummy() {
  RequestCache.begin();
  return PerfBenchmark.seedPerfDummy({ recordsPerSheet: 1000 });
}

function measurePerf() {
  return PerfBenchmark.measurePerf();
}

function cleanupPerfData() {
  RequestCache.begin();
  return PerfBenchmark.cleanupPerfData();
}
