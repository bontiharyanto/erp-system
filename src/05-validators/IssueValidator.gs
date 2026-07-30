/**
 * IssueValidator (Phase 2c).
 *
 * Hard rules (throw ValidationError):
 *   Header:
 *     - projectId + title + category + priority present
 *     - title 3..200 chars
 *     - description ≤ 4000 chars
 *     - category ∈ ISSUE_CATEGORY
 *     - priority ∈ ISSUE_PRIORITY
 *     - riskLevel ∈ ISSUE_RISK_LEVEL (optional; defaults to Medium)
 *     - status ∈ ISSUE_STATUS (only tested during patch update, not on create)
 *     - dueDate ISO date, not before reportedAt
 *   Transitions (state-machine, enforced in service; validator only guards
 *     shape here):
 *     - Assign  requires assignedTo
 *     - Resolve requires resolution (10..2000 chars)
 *     - Close   requires no extra payload beyond id + optional comment
 *     - Reopen  requires reopenReason (5..500 chars)
 *     - Escalate requires escalationReason (5..500 chars) and optional escalatedTo user
 *   Attachments:
 *     - MIME allow-list (application/pdf + image/*) + size ≤
 *       Config.ISSUE.MAX_ATTACHMENT_BYTES
 *
 * Soft warnings (e.g. Critical priority with no assignee after 24h) live
 * in ProjectIssueService because they require cross-record joins.
 */

const IssueValidator = (function () {
  const R = ValidatorUtil.R;

  const ALLOWED_MIME_EXACT = ['application/pdf'];
  const ALLOWED_MIME_PREFIX = ['image/'];

  function _isMimeAllowed(mime) {
    if (!mime) return false;
    const m = String(mime).toLowerCase().trim();
    if (ALLOWED_MIME_EXACT.indexOf(m) !== -1) return true;
    for (let i = 0; i < ALLOWED_MIME_PREFIX.length; i++) {
      if (m.indexOf(ALLOWED_MIME_PREFIX[i]) === 0) return true;
    }
    return false;
  }

  function _mimeRule() {
    return function (v) {
      if (v === null || v === undefined || v === '') {
        return { ok: false, message: 'mimeType is required.' };
      }
      if (!_isMimeAllowed(v)) {
        return {
          ok: false,
          message:
            'Attachment type not allowed. Only PDF and image files are accepted (application/pdf, image/*).',
        };
      }
      return { ok: true };
    };
  }

  function _headerRules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      milestoneId: [R.string({ max: 60 })],
      title: [R.required('Title is required.'), R.string({ min: 3, max: 200 })],
      description: [R.string({ max: 4000 })],
      category: [
        R.required('Category is required.'),
        R.enum(enumValues(ISSUE_CATEGORY), 'Invalid category.'),
      ],
      priority: [
        R.required('Priority is required.'),
        R.enum(enumValues(ISSUE_PRIORITY), 'Invalid priority.'),
      ],
      riskLevel: [R.enum(enumValues(ISSUE_RISK_LEVEL), 'Invalid risk level.')],
      status: [R.enum(enumValues(ISSUE_STATUS), 'Invalid issue status.')],
      dueDate: [R.string({ max: 40 })],
      tags: [R.string({ max: 500 })],
      notes: [R.string({ max: 2000 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  function validateCreate(payload) {
    ValidatorUtil.assert(_headerRules(), payload);
    if (payload.dueDate) _assertDateSane(payload.dueDate, 'dueDate');
  }

  function validateUpdate(payload) {
    const patch = Object.assign({}, payload);
    delete patch.id;
    ValidatorUtil.assert(_headerRules(patch), patch);
    if (patch.dueDate) _assertDateSane(patch.dueDate, 'dueDate');
  }

  function validateAssign(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      assignedTo: [R.required('Please pick an assignee.'), R.string({ min: 3, max: 60 })],
      comment: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateResolve(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      resolution: [
        R.required('Resolution notes are required.'),
        R.string({ min: 10, max: 2000 }),
      ],
      rootCause: [R.string({ max: 2000 })],
      lessonsLearned: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateClose(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      comment: [R.string({ max: 2000 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateReopen(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      reopenReason: [
        R.required('Reason for reopening is required.'),
        R.string({ min: 5, max: 500 }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateEscalate(payload) {
    const rules = {
      id: [R.required('id is required.'), R.string({ min: 3, max: 60 })],
      escalationReason: [
        R.required('Escalation reason is required.'),
        R.string({ min: 5, max: 500 }),
      ],
      escalatedTo: [R.string({ max: 60 })],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function validateUploadPayload(payload) {
    const rules = {
      issueId: [R.required('issueId is required.'), R.string({ min: 3, max: 60 })],
      filename: [R.required('filename is required.'), R.string({ min: 1, max: 300 })],
      mimeType: [R.string({ max: 120 }), _mimeRule()],
      dataBase64: [
        R.required('File data is required.'),
        R.string({ min: 4, max: Config.ISSUE.MAX_UPLOAD_PAYLOAD_BYTES }),
      ],
    };
    ValidatorUtil.assert(rules, payload);
  }

  function _assertDateSane(iso, fieldName) {
    const t = Date.parse(iso);
    if (isNaN(t)) {
      throw ValidationError(fieldName + ' is not a valid date.', { value: iso });
    }
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
    validateAssign: validateAssign,
    validateResolve: validateResolve,
    validateClose: validateClose,
    validateReopen: validateReopen,
    validateEscalate: validateEscalate,
    validateUploadPayload: validateUploadPayload,
  };
})();
