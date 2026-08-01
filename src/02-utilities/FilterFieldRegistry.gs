/**
 * FilterFieldRegistry — per-resource whitelist of fields the Advanced
 * Filter builder is allowed to query (Phase 2g).
 *
 * Two roles:
 *
 *   1. As a **whitelist** — `FilterEngine.apply()` refuses to evaluate a
 *      condition whose `field` is not in the registry for the current
 *      resource. This prevents a crafted payload from filtering on
 *      `passwordHash` or `approvalChain` or any other sensitive column
 *      that happens to be present on the row.
 *
 *   2. As **metadata for the client picker** — the client renders type-
 *      appropriate operator lists (contains vs gt/lt vs dateWithin) and
 *      value inputs (dropdown for enums / ref-picker for foreign keys /
 *      currency input for numeric fields) driven entirely by this data.
 *      That means adding a filterable field is a single-file diff.
 *
 * Field entry shape:
 *   {
 *     key: 'status',            // must match the field name on the row
 *     label: 'Status',
 *     type: 'string' | 'number' | 'currency' | 'date' | 'enum'
 *         | 'ref' | 'boolean',
 *     enum: <ENUMS reference>,  // enum type only
 *     ref: 'project'            // ref type — resource key on which the
 *                               // client resolves the ID to a label
 *   }
 *
 * `FILTER_TYPE_OPERATORS` maps field type → allowed operator array. The
 * client uses this to render the operator dropdown, and
 * `SavedFilterValidator.validate()` uses it to reject illegal combos
 * (e.g. `contains` on a number field).
 *
 * The `RESOURCES` map is the source of truth used by both server and
 * client — the client fetches it via `filter.metadata` on first load.
 */

const FilterFieldRegistry = (function () {

  /**
   * Field-type → allowed operators. Operators absent from this list
   * cannot be used against fields of the given type. Server- and
   * client-side validators consult this same table.
   */
  const FILTER_TYPE_OPERATORS = Object.freeze({
    string:   ['eq', 'neq', 'contains', 'notContains', 'startsWith', 'endsWith', 'isEmpty', 'isNotEmpty'],
    number:   ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'isEmpty', 'isNotEmpty'],
    currency: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between', 'isEmpty', 'isNotEmpty'],
    date:     ['eq', 'gt', 'gte', 'lt', 'lte', 'between', 'dateWithin', 'isEmpty', 'isNotEmpty'],
    enum:     ['eq', 'neq', 'in', 'notIn', 'isEmpty', 'isNotEmpty'],
    ref:      ['eq', 'neq', 'in', 'notIn', 'isEmpty', 'isNotEmpty'],
    boolean:  ['eq'],
  });

  /**
   * Per-resource field lists. Only fields appearing here are filterable
   * from the client. Order matters — the client renders the field
   * dropdown in this order.
   */
  const RESOURCES = Object.freeze({

    expense: {
      label: 'Expenses',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'EXPENSE_STATUS' },
        { key: 'projectId',      label: 'Project',         type: 'ref',  ref: 'project' },
        { key: 'requesterId',    label: 'Requester',       type: 'ref',  ref: 'user' },
        { key: 'categoryId',     label: 'Category',        type: 'ref',  ref: 'budgetCategory' },
        { key: 'maCode',         label: 'MA code',         type: 'string' },
        { key: 'amount',         label: 'Amount',          type: 'currency' },
        { key: 'expenseDate',    label: 'Expense date',    type: 'date' },
        { key: 'paymentMethod',  label: 'Payment method',  type: 'enum', enum: 'PAYMENT_METHOD' },
        { key: 'vendor',         label: 'Vendor',          type: 'string' },
        { key: 'description',    label: 'Description',     type: 'string' },
        { key: 'createdAt',      label: 'Created',         type: 'date' },
      ],
    },

    cashAdvance: {
      label: 'Cash Advances',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'CASH_ADVANCE_STATUS' },
        { key: 'projectId',      label: 'Project',         type: 'ref',  ref: 'project' },
        { key: 'requesterId',    label: 'Requester',       type: 'ref',  ref: 'user' },
        { key: 'categoryId',     label: 'Category',        type: 'ref',  ref: 'budgetCategory' },
        { key: 'maCode',         label: 'MA code',         type: 'string' },
        { key: 'amount',         label: 'Amount',          type: 'currency' },
        { key: 'requestedDate',  label: 'Requested',       type: 'date' },
        { key: 'disbursedDate',  label: 'Disbursed',       type: 'date' },
        { key: 'dueDate',        label: 'Due',             type: 'date' },
        { key: 'settledDate',    label: 'Settled',         type: 'date' },
        { key: 'purpose',        label: 'Purpose',         type: 'string' },
        { key: 'createdAt',      label: 'Created',         type: 'date' },
      ],
    },

    budgetRequest: {
      label: 'Budget Requests',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'BUDGET_REQUEST_STATUS' },
        { key: 'type',           label: 'Type',            type: 'enum', enum: 'BUDGET_REQUEST_TYPE' },
        { key: 'projectId',      label: 'Project',         type: 'ref',  ref: 'project' },
        { key: 'requesterId',    label: 'Requester',       type: 'ref',  ref: 'user' },
        { key: 'categoryId',     label: 'Category',        type: 'ref',  ref: 'budgetCategory' },
        { key: 'maCode',         label: 'MA code',         type: 'string' },
        { key: 'amount',         label: 'Amount',          type: 'currency' },
        { key: 'submittedAt',    label: 'Submitted',       type: 'date' },
        { key: 'appliedAt',      label: 'Applied',         type: 'date' },
        { key: 'justification',  label: 'Justification',   type: 'string' },
        { key: 'createdAt',      label: 'Created',         type: 'date' },
      ],
    },

    project: {
      label: 'Projects',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'PROJECT_STATUS' },
        { key: 'projectType',    label: 'Type',            type: 'enum', enum: 'PROJECT_TYPE' },
        { key: 'priority',       label: 'Priority',        type: 'enum', enum: 'PROJECT_PRIORITY' },
        { key: 'managerId',      label: 'Project Manager', type: 'ref',  ref: 'user' },
        { key: 'clientId',       label: 'Client',          type: 'ref',  ref: 'client' },
        { key: 'name',           label: 'Name',            type: 'string' },
        { key: 'projectNumber',  label: 'Project number',  type: 'string' },
        { key: 'location',       label: 'Location',        type: 'string' },
        { key: 'contractValue',  label: 'Contract value',  type: 'currency' },
        { key: 'progress',       label: 'Progress %',      type: 'number' },
        { key: 'startDate',      label: 'Start date',      type: 'date' },
        { key: 'endDate',        label: 'End date',        type: 'date' },
        { key: 'createdAt',      label: 'Created',         type: 'date' },
      ],
    },

    employee: {
      label: 'Employees',
      fields: [
        { key: 'employmentStatus', label: 'Employment status', type: 'enum', enum: 'EMPLOYMENT_STATUS' },
        { key: 'availabilityStatus', label: 'Availability', type: 'enum', enum: 'AVAILABILITY_STATUS' },
        { key: 'departmentId',   label: 'Department',      type: 'ref',  ref: 'department' },
        { key: 'positionId',     label: 'Position',        type: 'ref',  ref: 'position' },
        { key: 'firstName',      label: 'First name',      type: 'string' },
        { key: 'lastName',       label: 'Last name',       type: 'string' },
        { key: 'employeeNumber', label: 'Employee number', type: 'string' },
        { key: 'email',          label: 'Email',           type: 'string' },
        { key: 'joinDate',       label: 'Join date',       type: 'date' },
      ],
    },

    client: {
      label: 'Clients',
      fields: [
        { key: 'companyName',    label: 'Company name',    type: 'string' },
        { key: 'clientCode',     label: 'Client code',     type: 'string' },
        { key: 'industry',       label: 'Industry',        type: 'string' },
        { key: 'city',           label: 'City',            type: 'string' },
        { key: 'country',        label: 'Country',         type: 'string' },
        { key: 'contactPersonName', label: 'Contact name', type: 'string' },
        { key: 'createdAt',      label: 'Created',         type: 'date' },
      ],
    },

    issue: {
      label: 'Issues',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'ISSUE_STATUS' },
        { key: 'priority',       label: 'Priority',        type: 'enum', enum: 'ISSUE_PRIORITY' },
        { key: 'category',       label: 'Category',        type: 'enum', enum: 'ISSUE_CATEGORY' },
        { key: 'riskLevel',      label: 'Risk level',      type: 'enum', enum: 'ISSUE_RISK_LEVEL' },
        { key: 'projectId',      label: 'Project',         type: 'ref',  ref: 'project' },
        { key: 'assignedTo',     label: 'Assignee',        type: 'ref',  ref: 'user' },
        { key: 'reportedBy',     label: 'Reporter',        type: 'ref',  ref: 'user' },
        { key: 'title',          label: 'Title',           type: 'string' },
        { key: 'reportedAt',     label: 'Reported',        type: 'date' },
        { key: 'dueDate',        label: 'Due',             type: 'date' },
        { key: 'resolvedAt',     label: 'Resolved',        type: 'date' },
      ],
    },

    pettyCashFund: {
      label: 'Petty Cash — Funds',
      fields: [
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'PETTY_CASH_FUND_STATUS' },
        { key: 'custodianUserId', label: 'Custodian',      type: 'ref',  ref: 'user' },
        { key: 'name',           label: 'Name',            type: 'string' },
        { key: 'fundNumber',     label: 'Fund number',     type: 'string' },
        { key: 'currentBalance', label: 'Current balance', type: 'currency' },
        { key: 'floatAmount',    label: 'Float amount',    type: 'currency' },
        { key: 'openedAt',       label: 'Opened',          type: 'date' },
      ],
    },

    pettyCashEntry: {
      label: 'Petty Cash — Entries',
      fields: [
        { key: 'type',           label: 'Type',            type: 'enum', enum: 'PETTY_CASH_ENTRY_TYPE' },
        { key: 'status',         label: 'Status',          type: 'enum', enum: 'PETTY_CASH_ENTRY_STATUS' },
        { key: 'fundId',         label: 'Fund',            type: 'ref',  ref: 'pettyCashFund' },
        { key: 'projectId',      label: 'Project',         type: 'ref',  ref: 'project' },
        { key: 'categoryId',     label: 'Category',        type: 'ref',  ref: 'budgetCategory' },
        { key: 'submittedBy',    label: 'Submitter',       type: 'ref',  ref: 'user' },
        { key: 'amount',         label: 'Amount',          type: 'currency' },
        { key: 'entryDate',      label: 'Entry date',      type: 'date' },
        { key: 'payee',          label: 'Payee',           type: 'string' },
        { key: 'purpose',        label: 'Purpose',         type: 'string' },
      ],
    },
  });

  /** Public: full metadata block sent to the client on first load. */
  function metadata() {
    return {
      resources: RESOURCES,
      operators: FILTER_TYPE_OPERATORS,
      dateWindows: FILTER_DATE_WINDOW,
    };
  }

  /** Returns the resource entry (or null) — used by validator / engine. */
  function get(resource) {
    if (!resource) return null;
    const r = RESOURCES[resource];
    return r || null;
  }

  /** Returns a keyed { fieldKey: fieldMeta } lookup for a resource. */
  function fieldMap(resource) {
    const r = get(resource);
    if (!r) return {};
    const out = {};
    r.fields.forEach(function (f) { out[f.key] = f; });
    return out;
  }

  /** Ordered array of allowed field keys for a resource. */
  function fieldKeys(resource) {
    const r = get(resource);
    if (!r) return [];
    return r.fields.map(function (f) { return f.key; });
  }

  function operatorsForType(type) {
    return FILTER_TYPE_OPERATORS[type] || [];
  }

  function isOperatorAllowed(type, operator) {
    const list = FILTER_TYPE_OPERATORS[type];
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      if (list[i] === operator) return true;
    }
    return false;
  }

  function resourceKeys() {
    return Object.keys(RESOURCES);
  }

  return {
    metadata: metadata,
    get: get,
    fieldMap: fieldMap,
    fieldKeys: fieldKeys,
    operatorsForType: operatorsForType,
    isOperatorAllowed: isOperatorAllowed,
    resourceKeys: resourceKeys,
    RESOURCES: RESOURCES,
    FILTER_TYPE_OPERATORS: FILTER_TYPE_OPERATORS,
  };
})();
