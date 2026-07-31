/**
 * ReportService (Phase 2f) — orchestrates all analytical exports.
 *
 * Public surface:
 *   list(payload, ctx)   → catalogue of reports the caller can run
 *                          (params + defaults + allowed formats)
 *   run(payload, ctx)    → build a structured report spec + preview data;
 *                          NO file is produced, cheap enough to call for
 *                          in-app preview / filter change
 *   export(payload, ctx) → same as run() then hands off to ReportRenderer;
 *                          audits the event and returns a Drive file URL
 *
 * Each report is a pure builder function `_build<ReportName>(params, ctx)`
 * that returns a `spec` in the shape ReportRenderer understands. Builders
 * are responsible for:
 *   • Applying the caller's visibility scope ('own' → my projects only,
 *     etc.) — this mirrors how `PettyCashService.listFunds` scopes rows.
 *   • Reading only from repositories (no writes).
 *   • Producing money as raw numbers with a column-level numberFormat.
 *
 * Design notes:
 *   • Reports read at most from cached repos; a report over the whole
 *     ExpenseRepository is ~O(nExpenses) which is bounded by
 *     Config.REPORT.MAX_ROWS_PER_REPORT and will throw ValidationError
 *     if exceeded (client should tighten filters).
 *   • Preview data is returned in the same `sections[].rows` shape so the
 *     UI table can render straight off the spec — no second shape.
 *   • Audit event `report.EXPORT` records `{ type, format, params, rowCount,
 *     fileId, fileUrl }`. See `docs/05-security` § Audit Logs.
 */

const ReportService = (function () {

  // ---------------------------------------------------------------
  // Catalogue
  // ---------------------------------------------------------------

  const CATALOGUE = [
    {
      type: REPORT_TYPE.BUDGET_VS_ACTUAL,
      title: 'Budget vs Actual',
      description:
        'Per-project · fiscal year: planned vs realized on every MA line, ' +
        'with outstanding advances, remaining headroom, and utilisation.',
      params: [
        { key: 'projectId', label: 'Project', type: 'projectRef', required: true },
        { key: 'fiscalYear', label: 'Fiscal year', type: 'year', required: true },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
    {
      type: REPORT_TYPE.EXPENSE_REGISTER,
      title: 'Expense Register',
      description:
        'Every expense in the selected date range, with MA code, requester, ' +
        'vendor, amount, and status. Filterable by project, status, category.',
      params: [
        { key: 'from', label: 'From date', type: 'date', required: true },
        { key: 'to', label: 'To date', type: 'date', required: true },
        { key: 'projectId', label: 'Project (optional)', type: 'projectRef', required: false },
        { key: 'status', label: 'Status (optional)', type: 'enum', enum: 'EXPENSE_STATUS', required: false },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'SUPERVISOR', 'EMPLOYEE', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
    {
      type: REPORT_TYPE.CASH_ADVANCE_REGISTER,
      title: 'Cash Advance Register',
      description:
        'Cash advances in the selected date range with disbursement, ' +
        'expected settlement, and variance columns.',
      params: [
        { key: 'from', label: 'From date', type: 'date', required: true },
        { key: 'to', label: 'To date', type: 'date', required: true },
        { key: 'projectId', label: 'Project (optional)', type: 'projectRef', required: false },
        { key: 'status', label: 'Status (optional)', type: 'enum', enum: 'CASH_ADVANCE_STATUS', required: false },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'SUPERVISOR', 'EMPLOYEE', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
    {
      type: REPORT_TYPE.PETTY_CASH_STATEMENT,
      title: 'Petty Cash Statement',
      description:
        'Opening balance, every posted entry, and closing balance for a fund ' +
        'over the selected period. Custodian-friendly month-end statement.',
      params: [
        { key: 'fundId', label: 'Fund', type: 'pettyCashFundRef', required: true },
        { key: 'from', label: 'Period start', type: 'date', required: true },
        { key: 'to', label: 'Period end', type: 'date', required: true },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'SUPERVISOR', 'EMPLOYEE', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
    {
      type: REPORT_TYPE.PROJECT_PORTFOLIO,
      title: 'Project Portfolio',
      description:
        'Snapshot of all projects the caller can see, with client, PM, ' +
        'status, contract value, budget health, and progress %.',
      params: [
        { key: 'status', label: 'Status (optional)', type: 'enum', enum: 'PROJECT_STATUS', required: false },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
    {
      type: REPORT_TYPE.BUDGET_REQUEST_REGISTER,
      title: 'Budget Request Register',
      description:
        'All budget-request activity in the selected date range: type ' +
        '(Increase/Decrease/Transfer), source MA, target MA (Transfer only), ' +
        'amount, and applied before → after snapshots.',
      params: [
        { key: 'from', label: 'From date', type: 'date', required: true },
        { key: 'to', label: 'To date', type: 'date', required: true },
        { key: 'projectId', label: 'Project (optional)', type: 'projectRef', required: false },
        { key: 'status', label: 'Status (optional)', type: 'enum', enum: 'BUDGET_REQUEST_STATUS', required: false },
      ],
      audience: ['DIRECTOR', 'FINANCE', 'PM', 'OM', 'ADMIN'],
      formats: [REPORT_FORMAT.PDF, REPORT_FORMAT.XLSX, REPORT_FORMAT.CSV],
    },
  ];

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  function list(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError();
    PermissionService.require(ctx, 'report', 'read', 'own');
    const role = String(ctx.roleCode || '').toUpperCase();
    const visible = CATALOGUE.filter(function (r) {
      return r.audience.indexOf('*') !== -1 || r.audience.indexOf(role) !== -1;
    }).map(function (r) {
      return {
        type: r.type,
        title: r.title,
        description: r.description,
        params: r.params,
        formats: r.formats,
        canExport: PermissionService.can(ctx, 'report', 'export', 'own'),
      };
    });
    return Response.ok({ reports: visible });
  }

  function run(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError();
    PermissionService.require(ctx, 'report', 'read', 'own');
    const p = payload || {};
    const type = _requireType(p.type);
    ReportValidator.validate(type, p.params || {});
    const spec = _buildSpec(type, p.params || {}, ctx);
    return Response.ok({
      type: type,
      spec: spec,
      rowCount: _rowCountFor(spec),
    });
  }

  function exportReport(payload, ctx) {
    if (!ctx || !ctx.userId) throw AuthError();
    PermissionService.require(ctx, 'report', 'export', 'own');
    const p = payload || {};
    const type = _requireType(p.type);
    const format = _requireFormat(p.format);
    ReportValidator.validate(type, p.params || {});

    const spec = _buildSpec(type, p.params || {}, ctx);
    const rowCount = _rowCountFor(spec);
    _guardRowCount(rowCount);

    const rendered = ReportRenderer.render(spec, format);
    AuditService.log({
      action: AUDIT_ACTION.EXPORT,
      module: AUDIT_MODULE.REPORT,
      entityId: type,
      newValue: {
        type: type,
        format: format,
        params: p.params || {},
        rowCount: rowCount,
        fileId: rendered.fileId || null,
        fileUrl: rendered.url || null,
        filename: rendered.filename || null,
      },
    }, ctx);

    return Response.ok({
      type: type,
      format: format,
      fileId: rendered.fileId || null,
      fileUrl: rendered.url || null,
      filename: rendered.filename || null,
      mimeType: rendered.mimeType || null,
      size: rendered.size || 0,
      rowCount: rowCount,
      // CSV renderer returns the raw text so the client can offer an
      // instant browser download without a second round-trip.
      csv: rendered.csv || null,
    });
  }

  // ---------------------------------------------------------------
  // Builders
  // ---------------------------------------------------------------

  function _buildSpec(type, params, ctx) {
    switch (type) {
      case REPORT_TYPE.BUDGET_VS_ACTUAL:      return _buildBudgetVsActual(params, ctx);
      case REPORT_TYPE.EXPENSE_REGISTER:      return _buildExpenseRegister(params, ctx);
      case REPORT_TYPE.CASH_ADVANCE_REGISTER: return _buildCashAdvanceRegister(params, ctx);
      case REPORT_TYPE.PETTY_CASH_STATEMENT:  return _buildPettyCashStatement(params, ctx);
      case REPORT_TYPE.PROJECT_PORTFOLIO:     return _buildProjectPortfolio(params, ctx);
      case REPORT_TYPE.BUDGET_REQUEST_REGISTER: return _buildBudgetRequestRegister(params, ctx);
      default:
        throw ValidationError('Unknown report type: ' + type, { type: 'unknown' });
    }
  }

  // ---- 1. Budget vs Actual --------------------------------------

  function _buildBudgetVsActual(params, ctx) {
    const project = ProjectRepository.findById(params.projectId);
    if (!project) throw NotFoundError('Project', params.projectId);
    _assertProjectVisible(project, ctx);

    const budget = BudgetRepository.findByProjectAndYear(project.id, Number(params.fiscalYear));
    if (!budget) {
      throw NotFoundError('Budget', 'project=' + project.id + ' FY=' + params.fiscalYear);
    }

    const details = BudgetDetailRepository.findByBudget(budget.id)
      .filter(function (d) { return !d.isDeleted; });

    const categories = _indexById(BudgetCategoryRepository.findAll());
    const client = project.clientId ? ClientRepository.findById(project.clientId) : null;
    const manager = project.managerId ? EmployeeRepository.findById(project.managerId) : null;

    const rows = details.map(function (d) {
      const cat = categories[d.categoryId];
      const planned = Number(d.plannedAmount) || 0;
      const realized = Number(d.realizedAmount) || 0;
      const outstanding = Number(d.outstandingAdvanceAmount) || 0;
      const remaining = planned - realized - outstanding;
      return {
        maCode: d.maCode || '',
        category: cat ? cat.code + ' — ' + cat.name : '(uncategorised)',
        planned: planned,
        realized: realized,
        outstanding: outstanding,
        remaining: remaining,
        utilization: planned > 0 ? realized / planned : 0,
      };
    });

    // Deterministic ordering — MA code alphabetical.
    rows.sort(function (a, b) { return String(a.maCode).localeCompare(String(b.maCode)); });

    const totals = rows.reduce(function (acc, r) {
      acc.planned += r.planned;
      acc.realized += r.realized;
      acc.outstanding += r.outstanding;
      acc.remaining += r.remaining;
      return acc;
    }, { planned: 0, realized: 0, outstanding: 0, remaining: 0 });

    return {
      title: 'Budget vs Actual — ' + project.name + ' · FY' + params.fiscalYear,
      subtitle: 'Generated ' + DateUtil.formatDateTime(new Date()) + ' · ' + _scopeLabel(ctx),
      meta: [
        { label: 'Project', value: project.name + ' (' + project.projectNumber + ')' },
        { label: 'Client',  value: client ? client.companyName : '—' },
        { label: 'PM',      value: manager ? [manager.firstName, manager.lastName].filter(Boolean).join(' ') : '—' },
        { label: 'Fiscal year', value: String(params.fiscalYear) },
        { label: 'Budget status', value: budget.status || 'Draft' },
        { label: 'Currency', value: Config.DEFAULT_CURRENCY || 'IDR' },
      ],
      sections: [{
        title: 'Line items',
        columns: [
          { key: 'maCode',      label: 'MA',        width: 80,  align: 'left' },
          { key: 'category',    label: 'Category',  width: 220, align: 'left', wrap: true },
          { key: 'planned',     label: 'Planned',   width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'realized',    label: 'Realized',  width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'outstanding', label: 'Outstanding', width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'remaining',   label: 'Remaining', width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'utilization', label: 'Util. %',   width: 90,  align: 'right', numberFormat: '0.0%' },
        ],
        rows: rows,
        totalRow: {
          maCode: '',
          category: 'Total',
          planned: totals.planned,
          realized: totals.realized,
          outstanding: totals.outstanding,
          remaining: totals.remaining,
          utilization: totals.planned > 0 ? totals.realized / totals.planned : 0,
        },
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Budget vs Actual · confidential',
    };
  }

  // ---- 2. Expense Register --------------------------------------

  function _buildExpenseRegister(params, ctx) {
    _assertDateRange(params.from, params.to);
    const from = params.from;
    const to = params.to;

    const projectFilter = params.projectId || null;
    const statusFilter = params.status || null;

    const visibleProjectIds = _visibleProjectIdsFor(ctx, 'expense');
    const allExpenses = ExpenseRepository.findAll()
      .filter(function (e) { return !e.isDeleted; });

    const projects = _indexById(ProjectRepository.findAll());
    const categories = _indexById(BudgetCategoryRepository.findAll());
    const users = _indexById(UserRepository.findAll());
    const employees = _indexById(EmployeeRepository.findAll());

    const rows = allExpenses.filter(function (e) {
      const d = e.expenseDate || '';
      if (d < from || d > to) return false;
      if (projectFilter && e.projectId !== projectFilter) return false;
      if (statusFilter && e.status !== statusFilter) return false;
      if (visibleProjectIds !== 'ALL') {
        if (!visibleProjectIds[e.projectId] && e.requesterId !== ctx.userId) return false;
      }
      return true;
    }).map(function (e) {
      const p = projects[e.projectId];
      const cat = categories[e.categoryId];
      const requester = _resolveDisplayName(e.requesterId, users, employees);
      return {
        date: e.expenseDate || '',
        number: e.expenseNumber || '',
        project: p ? p.name : '',
        maCode: e.maCode || '',
        category: cat ? cat.code : '',
        requester: requester,
        vendor: e.vendor || '',
        description: e.description || '',
        amount: Number(e.amount) || 0,
        status: e.status || '',
      };
    });

    rows.sort(function (a, b) {
      const dc = String(b.date).localeCompare(String(a.date));
      return dc !== 0 ? dc : String(a.number).localeCompare(String(b.number));
    });

    const total = rows.reduce(function (s, r) { return s + r.amount; }, 0);

    return {
      title: 'Expense Register · ' + from + ' → ' + to,
      subtitle: 'Generated ' + DateUtil.formatDateTime(new Date()) + ' · ' + _scopeLabel(ctx),
      meta: _rangeMeta(from, to, projectFilter, statusFilter, projects),
      sections: [{
        title: rows.length + ' expense' + (rows.length === 1 ? '' : 's'),
        columns: [
          { key: 'date',       label: 'Date',       width: 90,  align: 'left' },
          { key: 'number',     label: 'No.',        width: 110, align: 'left' },
          { key: 'project',    label: 'Project',    width: 180, align: 'left', wrap: true },
          { key: 'maCode',     label: 'MA',         width: 70,  align: 'left' },
          { key: 'category',   label: 'Category',   width: 90,  align: 'left' },
          { key: 'requester',  label: 'Requester',  width: 150, align: 'left' },
          { key: 'vendor',     label: 'Vendor',     width: 140, align: 'left' },
          { key: 'description', label: 'Description', width: 240, align: 'left', wrap: true },
          { key: 'amount',     label: 'Amount',     width: 110, align: 'right', numberFormat: '#,##0' },
          { key: 'status',     label: 'Status',     width: 100, align: 'left' },
        ],
        rows: rows,
        totalRow: { description: 'Total', amount: total },
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Expense Register · confidential',
    };
  }

  // ---- 3. Cash Advance Register ---------------------------------

  function _buildCashAdvanceRegister(params, ctx) {
    _assertDateRange(params.from, params.to);
    const from = params.from;
    const to = params.to;

    const projectFilter = params.projectId || null;
    const statusFilter = params.status || null;
    const visibleProjectIds = _visibleProjectIdsFor(ctx, 'cashAdvance');

    const projects = _indexById(ProjectRepository.findAll());
    const users = _indexById(UserRepository.findAll());
    const employees = _indexById(EmployeeRepository.findAll());

    const rows = CashAdvanceRepository.findAll()
      .filter(function (r) { return !r.isDeleted; })
      .filter(function (r) {
        const d = (r.submittedAt || r.createdAt || '').substring(0, 10);
        if (d && (d < from || d > to)) return false;
        if (projectFilter && r.projectId !== projectFilter) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        if (visibleProjectIds !== 'ALL') {
          if (!visibleProjectIds[r.projectId] && r.requesterId !== ctx.userId) return false;
        }
        return true;
      })
      .map(function (r) {
        const p = projects[r.projectId];
        const requester = _resolveDisplayName(r.requesterId, users, employees);
        const actual = Number(r.settlementActualAmount) || 0;
        const amount = Number(r.amount) || 0;
        const variance = r.status === CASH_ADVANCE_STATUS.SETTLED ? (actual - amount) : 0;
        return {
          date: (r.submittedAt || r.createdAt || '').substring(0, 10),
          number: r.advanceNumber || '',
          project: p ? p.name : '',
          maCode: r.maCode || '',
          requester: requester,
          purpose: r.purpose || '',
          amount: amount,
          expected: r.expectedSettlementDate || '',
          settledAt: (r.settledAt || '').substring(0, 10),
          actual: actual,
          variance: variance,
          status: r.status || '',
        };
      });

    rows.sort(function (a, b) {
      const dc = String(b.date).localeCompare(String(a.date));
      return dc !== 0 ? dc : String(a.number).localeCompare(String(b.number));
    });

    const totalAmount = rows.reduce(function (s, r) { return s + r.amount; }, 0);
    const totalActual = rows.reduce(function (s, r) { return s + (Number(r.actual) || 0); }, 0);
    const totalVariance = rows.reduce(function (s, r) { return s + (Number(r.variance) || 0); }, 0);

    return {
      title: 'Cash Advance Register · ' + from + ' → ' + to,
      subtitle: 'Generated ' + DateUtil.formatDateTime(new Date()) + ' · ' + _scopeLabel(ctx),
      meta: _rangeMeta(from, to, projectFilter, statusFilter, projects),
      sections: [{
        title: rows.length + ' cash advance' + (rows.length === 1 ? '' : 's'),
        columns: [
          { key: 'date',      label: 'Submitted',  width: 100, align: 'left' },
          { key: 'number',    label: 'No.',        width: 110, align: 'left' },
          { key: 'project',   label: 'Project',    width: 180, align: 'left', wrap: true },
          { key: 'maCode',    label: 'MA',         width: 70,  align: 'left' },
          { key: 'requester', label: 'Requester',  width: 150, align: 'left' },
          { key: 'purpose',   label: 'Purpose',    width: 260, align: 'left', wrap: true },
          { key: 'amount',    label: 'Advance',    width: 110, align: 'right', numberFormat: '#,##0' },
          { key: 'expected',  label: 'Exp. settle', width: 100, align: 'left' },
          { key: 'settledAt', label: 'Settled',    width: 100, align: 'left' },
          { key: 'actual',    label: 'Actual',     width: 110, align: 'right', numberFormat: '#,##0' },
          { key: 'variance',  label: 'Variance',   width: 110, align: 'right', numberFormat: '#,##0;[Red]-#,##0' },
          { key: 'status',    label: 'Status',     width: 130, align: 'left' },
        ],
        rows: rows,
        totalRow: {
          purpose: 'Total',
          amount: totalAmount,
          actual: totalActual,
          variance: totalVariance,
        },
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Cash Advance Register · confidential',
    };
  }

  // ---- 4. Petty Cash Statement ----------------------------------

  function _buildPettyCashStatement(params, ctx) {
    _assertDateRange(params.from, params.to);

    const fund = PettyCashFundRepository.findById(params.fundId);
    if (!fund) throw NotFoundError('PettyCashFund', params.fundId);
    _assertFundVisible(fund, ctx);

    const custodian = _resolveDisplayName(fund.custodianUserId,
      _indexById(UserRepository.findAll()), _indexById(EmployeeRepository.findAll()));

    const project = fund.projectId ? ProjectRepository.findById(fund.projectId) : null;
    const categories = _indexById(BudgetCategoryRepository.findAll());

    // Entries: only Posted contribute to the ledger. Include others for
    // visibility but flag them.
    const allEntries = PettyCashEntryRepository.findByFund(fund.id)
      .filter(function (e) { return !e.isDeleted; })
      .filter(function (e) {
        const d = e.entryDate || '';
        return d >= params.from && d <= params.to;
      });

    // Opening balance is the fund's currentBalance minus the sum of all
    // Posted entries WITHIN the window PLUS all Posted entries AFTER the
    // window. Equivalently: current − (posted from window start to now).
    const posted = PettyCashEntryRepository.findByFund(fund.id)
      .filter(function (e) { return !e.isDeleted && e.status === PETTY_CASH_ENTRY_STATUS.POSTED; })
      .sort(function (a, b) { return String(a.postedAt || '').localeCompare(String(b.postedAt || '')); });

    const postedAfterOrEqualStart = posted.filter(function (e) {
      return (e.entryDate || '') >= params.from;
    });
    const deltaSincePeriodStart = postedAfterOrEqualStart.reduce(function (s, e) {
      return s + (Number(e.amountSigned) || 0);
    }, 0);
    const openingBalance = (Number(fund.currentBalance) || 0) - deltaSincePeriodStart;

    // Filter posted entries within the window for the statement.
    const inWindow = allEntries.slice().sort(function (a, b) {
      return String(a.entryDate || '').localeCompare(String(b.entryDate || ''))
        || String(a.entryNumber || '').localeCompare(String(b.entryNumber || ''));
    });

    let running = openingBalance;
    const rows = inWindow.map(function (e) {
      const cat = e.categoryId ? categories[e.categoryId] : null;
      const inn = e.status === PETTY_CASH_ENTRY_STATUS.POSTED && Number(e.amountSigned) > 0
        ? Number(e.amountSigned) : 0;
      const out = e.status === PETTY_CASH_ENTRY_STATUS.POSTED && Number(e.amountSigned) < 0
        ? -Number(e.amountSigned) : 0;
      if (e.status === PETTY_CASH_ENTRY_STATUS.POSTED) running += Number(e.amountSigned) || 0;
      return {
        date: e.entryDate || '',
        number: e.entryNumber || '',
        type: e.type || '',
        description: e.description || '',
        category: cat ? cat.code : '',
        vendor: e.vendor || '',
        in: inn,
        out: out,
        balance: e.status === PETTY_CASH_ENTRY_STATUS.POSTED ? running : null,
        status: e.status || '',
      };
    });

    const totalIn = rows.reduce(function (s, r) { return s + Number(r.in || 0); }, 0);
    const totalOut = rows.reduce(function (s, r) { return s + Number(r.out || 0); }, 0);

    return {
      title: 'Petty Cash Statement — ' + fund.name + ' (' + fund.fundNumber + ')',
      subtitle: params.from + ' → ' + params.to + ' · Generated ' + DateUtil.formatDateTime(new Date()),
      meta: [
        { label: 'Fund', value: fund.name + ' (' + fund.fundNumber + ')' },
        { label: 'Custodian', value: custodian || '—' },
        { label: 'Project', value: project ? project.name : '—' },
        { label: 'Opening balance', value: openingBalance },
        { label: 'Closing balance', value: fund.currentBalance },
        { label: 'Currency', value: fund.currency || Config.DEFAULT_CURRENCY || 'IDR' },
      ],
      sections: [{
        title: 'Entries (' + rows.length + ')',
        columns: [
          { key: 'date',       label: 'Date',       width: 90,  align: 'left' },
          { key: 'number',     label: 'No.',        width: 110, align: 'left' },
          { key: 'type',       label: 'Type',       width: 100, align: 'left' },
          { key: 'description', label: 'Description', width: 260, align: 'left', wrap: true },
          { key: 'category',   label: 'Category',   width: 80,  align: 'left' },
          { key: 'vendor',     label: 'Vendor',     width: 140, align: 'left' },
          { key: 'in',         label: 'In',         width: 100, align: 'right', numberFormat: '#,##0;;' },
          { key: 'out',        label: 'Out',        width: 100, align: 'right', numberFormat: '#,##0;;' },
          { key: 'balance',    label: 'Balance',    width: 110, align: 'right', numberFormat: '#,##0;[Red]-#,##0' },
          { key: 'status',     label: 'Status',     width: 90,  align: 'left' },
        ],
        rows: rows,
        totalRow: {
          type: 'Totals (posted)',
          in: totalIn,
          out: totalOut,
          balance: fund.currentBalance,
        },
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Petty Cash Statement · confidential',
    };
  }

  // ---- 5. Project Portfolio -------------------------------------

  function _buildProjectPortfolio(params, ctx) {
    const statusFilter = params.status || null;
    const visibleProjectIds = _visibleProjectIdsFor(ctx, 'project');

    const clients = _indexById(ClientRepository.findAll());
    const employees = _indexById(EmployeeRepository.findAll());

    // Cache aggregates: sum planned/realized across every budget/detail
    // for each project. One repo scan each.
    const budgets = BudgetRepository.findAll();
    const budgetById = _indexById(budgets);
    const details = BudgetDetailRepository.findAll();

    const plannedByProject = {};
    const realizedByProject = {};
    details.forEach(function (d) {
      const b = budgetById[d.budgetId];
      if (!b) return;
      plannedByProject[b.projectId] = (plannedByProject[b.projectId] || 0) + (Number(d.plannedAmount) || 0);
      realizedByProject[b.projectId] = (realizedByProject[b.projectId] || 0) + (Number(d.realizedAmount) || 0);
    });

    const projects = ProjectRepository.findAll().filter(function (p) {
      if (p.isDeleted) return false;
      if (statusFilter && p.status !== statusFilter) return false;
      if (visibleProjectIds !== 'ALL' && !visibleProjectIds[p.id]) return false;
      return true;
    }).map(function (p) {
      const client = p.clientId ? clients[p.clientId] : null;
      const manager = p.managerId ? employees[p.managerId] : null;
      const planned = plannedByProject[p.id] || 0;
      const realized = realizedByProject[p.id] || 0;
      const contract = Number(p.contractValue) || 0;
      return {
        number: p.projectNumber || '',
        name: p.name || '',
        client: client ? client.companyName : '',
        pm: manager ? [manager.firstName, manager.lastName].filter(Boolean).join(' ') : '',
        status: p.status || '',
        priority: p.priority || '',
        startDate: p.startDate || '',
        endDate: p.endDate || '',
        contract: contract,
        planned: planned,
        realized: realized,
        remaining: planned - realized,
        utilization: planned > 0 ? realized / planned : 0,
        progress: (Number(p.progress) || 0) / 100,
      };
    });

    projects.sort(function (a, b) {
      const bucket = { Draft: 0, Active: 1, OnHold: 2, Completed: 3, Cancelled: 4 };
      const ba = bucket[a.status] != null ? bucket[a.status] : 5;
      const bb = bucket[b.status] != null ? bucket[b.status] : 5;
      if (ba !== bb) return ba - bb;
      return String(b.startDate).localeCompare(String(a.startDate));
    });

    const totals = projects.reduce(function (acc, p) {
      acc.contract += p.contract;
      acc.planned += p.planned;
      acc.realized += p.realized;
      acc.remaining += p.remaining;
      return acc;
    }, { contract: 0, planned: 0, realized: 0, remaining: 0 });

    return {
      title: 'Project Portfolio' + (statusFilter ? ' — ' + statusFilter : ''),
      subtitle: 'Generated ' + DateUtil.formatDateTime(new Date()) + ' · ' + _scopeLabel(ctx),
      meta: [
        { label: 'Projects', value: String(projects.length) },
        { label: 'Currency', value: Config.DEFAULT_CURRENCY || 'IDR' },
      ],
      sections: [{
        title: 'Projects',
        columns: [
          { key: 'number',      label: 'No.',       width: 110, align: 'left' },
          { key: 'name',        label: 'Project',   width: 200, align: 'left', wrap: true },
          { key: 'client',      label: 'Client',    width: 160, align: 'left', wrap: true },
          { key: 'pm',          label: 'PM',        width: 140, align: 'left' },
          { key: 'status',      label: 'Status',    width: 90,  align: 'left' },
          { key: 'priority',    label: 'Priority',  width: 80,  align: 'left' },
          { key: 'startDate',   label: 'Start',     width: 90,  align: 'left' },
          { key: 'endDate',     label: 'End',       width: 90,  align: 'left' },
          { key: 'contract',    label: 'Contract',  width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'planned',     label: 'Planned',   width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'realized',    label: 'Realized',  width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'remaining',   label: 'Remaining', width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'utilization', label: 'Util.',     width: 70,  align: 'right', numberFormat: '0.0%' },
          { key: 'progress',    label: 'Progress',  width: 80,  align: 'right', numberFormat: '0.0%' },
        ],
        rows: projects,
        totalRow: {
          name: 'Total (' + projects.length + ')',
          contract: totals.contract,
          planned: totals.planned,
          realized: totals.realized,
          remaining: totals.remaining,
          utilization: totals.planned > 0 ? totals.realized / totals.planned : 0,
        },
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Project Portfolio · confidential',
    };
  }

  // ---- 6. Budget Request Register -------------------------------

  function _buildBudgetRequestRegister(params, ctx) {
    _assertDateRange(params.from, params.to);
    const from = params.from;
    const to = params.to;

    const projectFilter = params.projectId || null;
    const statusFilter = params.status || null;
    const visibleProjectIds = _visibleProjectIdsFor(ctx, 'budgetRequest');

    const projects = _indexById(ProjectRepository.findAll());
    const users = _indexById(UserRepository.findAll());
    const employees = _indexById(EmployeeRepository.findAll());

    const rows = BudgetRequestRepository.findAll()
      .filter(function (r) { return !r.isDeleted; })
      .filter(function (r) {
        const d = (r.submittedAt || r.createdAt || '').substring(0, 10);
        if (d && (d < from || d > to)) return false;
        if (projectFilter && r.projectId !== projectFilter) return false;
        if (statusFilter && r.status !== statusFilter) return false;
        if (visibleProjectIds !== 'ALL') {
          if (!visibleProjectIds[r.projectId] && r.requesterId !== ctx.userId) return false;
        }
        return true;
      })
      .map(function (r) {
        const p = projects[r.projectId];
        const requester = _resolveDisplayName(r.requesterId, users, employees);
        return {
          date: (r.submittedAt || r.createdAt || '').substring(0, 10),
          number: r.requestNumber || '',
          project: p ? p.name : '',
          type: r.type || '',
          fromMa: r.maCode || '',
          toMa: r.targetMaCode || '',
          amount: Number(r.amount) || 0,
          before: Number(r.appliedBudgetDetailBefore) || null,
          after: Number(r.appliedBudgetDetailAfter) || null,
          appliedAt: (r.appliedAt || '').substring(0, 10),
          requester: requester,
          status: r.status || '',
        };
      });

    rows.sort(function (a, b) {
      const dc = String(b.date).localeCompare(String(a.date));
      return dc !== 0 ? dc : String(a.number).localeCompare(String(b.number));
    });

    const totalIncrease = rows
      .filter(function (r) { return r.type === BUDGET_REQUEST_TYPE.INCREASE && r.status === BUDGET_REQUEST_STATUS.APPLIED; })
      .reduce(function (s, r) { return s + r.amount; }, 0);
    const totalDecrease = rows
      .filter(function (r) { return r.type === BUDGET_REQUEST_TYPE.DECREASE && r.status === BUDGET_REQUEST_STATUS.APPLIED; })
      .reduce(function (s, r) { return s + r.amount; }, 0);
    const totalTransfer = rows
      .filter(function (r) { return r.type === BUDGET_REQUEST_TYPE.TRANSFER && r.status === BUDGET_REQUEST_STATUS.APPLIED; })
      .reduce(function (s, r) { return s + r.amount; }, 0);

    return {
      title: 'Budget Request Register · ' + from + ' → ' + to,
      subtitle: 'Generated ' + DateUtil.formatDateTime(new Date()) + ' · ' + _scopeLabel(ctx),
      meta: [
        { label: 'From', value: from },
        { label: 'To', value: to },
        { label: 'Project', value: projectFilter ? (projects[projectFilter] ? projects[projectFilter].name : projectFilter) : 'All' },
        { label: 'Status filter', value: statusFilter || 'All' },
        { label: 'Applied — Increase', value: totalIncrease },
        { label: 'Applied — Decrease', value: totalDecrease },
        { label: 'Applied — Transfer', value: totalTransfer },
      ],
      sections: [{
        title: rows.length + ' request' + (rows.length === 1 ? '' : 's'),
        columns: [
          { key: 'date',      label: 'Submitted', width: 100, align: 'left' },
          { key: 'number',    label: 'No.',       width: 110, align: 'left' },
          { key: 'project',   label: 'Project',   width: 200, align: 'left', wrap: true },
          { key: 'type',      label: 'Type',      width: 90,  align: 'left' },
          { key: 'fromMa',    label: 'From MA',   width: 90,  align: 'left' },
          { key: 'toMa',      label: 'To MA',     width: 90,  align: 'left' },
          { key: 'amount',    label: 'Amount',    width: 120, align: 'right', numberFormat: '#,##0' },
          { key: 'before',    label: 'Before',    width: 120, align: 'right', numberFormat: '#,##0;;' },
          { key: 'after',     label: 'After',     width: 120, align: 'right', numberFormat: '#,##0;;' },
          { key: 'appliedAt', label: 'Applied',   width: 100, align: 'left' },
          { key: 'requester', label: 'Requester', width: 150, align: 'left' },
          { key: 'status',    label: 'Status',    width: 120, align: 'left' },
        ],
        rows: rows,
      }],
      pdfOrientation: 'landscape',
      footer: Config.COMPANY_NAME + ' · Budget Request Register · confidential',
    };
  }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  function _requireType(type) {
    const values = enumValues(REPORT_TYPE);
    if (!type || values.indexOf(type) === -1) {
      throw ValidationError('Unknown report type: ' + (type || ''), { type: 'required' });
    }
    return type;
  }

  function _requireFormat(format) {
    const values = enumValues(REPORT_FORMAT);
    if (!format || values.indexOf(String(format).toLowerCase()) === -1) {
      throw ValidationError('Unknown report format: ' + (format || ''), { format: 'required' });
    }
    return String(format).toLowerCase();
  }

  function _rowCountFor(spec) {
    return (spec.sections || []).reduce(function (s, sec) {
      return s + ((sec.rows || []).length);
    }, 0);
  }

  function _guardRowCount(count) {
    const cap = (Config.REPORT && Config.REPORT.MAX_ROWS_PER_REPORT) || 5000;
    if (count > cap) {
      throw ValidationError(
        'This report has ' + count + ' rows which exceeds the ' + cap +
          ' cap. Please tighten the date range or add filters.',
        { rowCount: 'over_cap' }
      );
    }
  }

  function _assertDateRange(from, to) {
    if (!from || !to) {
      throw ValidationError('Date range is required.', {
        from: from ? undefined : 'required',
        to: to ? undefined : 'required',
      });
    }
    if (!DateUtil.isValidDate(from) || !DateUtil.isValidDate(to)) {
      throw ValidationError('Invalid date format (expected YYYY-MM-DD).', {
        from: DateUtil.isValidDate(from) ? undefined : 'invalid',
        to: DateUtil.isValidDate(to) ? undefined : 'invalid',
      });
    }
    if (from > to) {
      throw ValidationError('"From" must be on or before "To".', { to: 'before_from' });
    }
  }

  function _rangeMeta(from, to, projectFilter, statusFilter, projects) {
    return [
      { label: 'From', value: from },
      { label: 'To', value: to },
      { label: 'Project', value: projectFilter
        ? (projects[projectFilter] ? projects[projectFilter].name : projectFilter)
        : 'All' },
      { label: 'Status filter', value: statusFilter || 'All' },
      { label: 'Currency', value: Config.DEFAULT_CURRENCY || 'IDR' },
    ];
  }

  function _indexById(rows) {
    const out = {};
    (rows || []).forEach(function (r) { if (r && r.id) out[r.id] = r; });
    return out;
  }

  function _resolveDisplayName(userId, usersById, employeesById) {
    if (!userId) return '';
    const u = usersById[userId];
    if (!u) return '';
    if (u.employeeId && employeesById[u.employeeId]) {
      const e = employeesById[u.employeeId];
      const full = [e.firstName, e.lastName].filter(Boolean).join(' ');
      if (full) return full;
    }
    return u.email || '';
  }

  function _visibleProjectIdsFor(ctx, resource) {
    // 'all' scope → return sentinel so we skip filtering.
    if (PermissionService.can(ctx, resource, 'read', 'all')) return 'ALL';
    const map = {};
    // Team scope: projects I'm actively assigned to OR that I manage.
    if (ctx.employeeId) {
      // Assignments
      try {
        AssignmentRepository.findByEmployee(ctx.employeeId).forEach(function (a) {
          if (a.assignmentStatus === ASSIGNMENT_STATUS.ACTIVE) map[a.projectId] = true;
        });
      } catch (_e) { /* older builds may not have this repo call */ }
      // Projects where I am the PM
      try {
        ProjectRepository.findByManager(ctx.employeeId).forEach(function (p) {
          if (!p.isDeleted) map[p.id] = true;
        });
      } catch (_e) { /* ignore */ }
    }
    return map;
  }

  function _assertProjectVisible(project, ctx) {
    const visible = _visibleProjectIdsFor(ctx, 'project');
    if (visible === 'ALL') return;
    if (visible[project.id]) return;
    // Fallback: the reader might still have expense/CA/budget scope on this
    // project via assignment; treat 'own' project.read as a floor for reports.
    if (PermissionService.can(ctx, 'project', 'read', 'team') && visible[project.id]) return;
    throw PermissionError('report', 'read');
  }

  function _assertFundVisible(fund, ctx) {
    if (PermissionService.can(ctx, 'pettyCash', 'read', 'all')) return;
    if (fund.custodianUserId === ctx.userId) return;
    const visible = _visibleProjectIdsFor(ctx, 'pettyCash');
    if (visible === 'ALL') return;
    if (fund.projectId && visible[fund.projectId]) return;
    throw PermissionError('report', 'read');
  }

  function _scopeLabel(ctx) {
    if (PermissionService.can(ctx, 'report', 'read', 'all')) return 'scope: organisation-wide';
    if (PermissionService.can(ctx, 'report', 'read', 'team')) return 'scope: my projects';
    return 'scope: own records';
  }

  return {
    list: list,
    run: run,
    export: exportReport,
    _buildSpec: _buildSpec,       // exported for future in-service reuse
    _catalogue: CATALOGUE,        // exposed for test fixtures / docs
  };
})();
