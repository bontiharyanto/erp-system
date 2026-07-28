/**
 * AssignmentValidator.
 *
 * Hard rules are enforced via ValidatorUtil (throws ValidationError):
 *   - projectId + employeeId + role are required and shape-valid
 *   - role is a member of ASSIGNMENT_ROLE
 *   - assignmentStatus is a member of ASSIGNMENT_STATUS
 *   - allocationPercentage in (0, 100]
 *   - startDate + endDate present, endDate >= startDate
 *
 * Soft warnings (returned as a `warnings` array by the service, never
 * throw) live in AssignmentService because they require cross-record
 * queries the validator does not own:
 *   - allocation would push an employee > 100% during the overlap window
 *   - same employee already assigned to same project + role in overlap
 *   - assignment window falls outside the parent project window
 */

const AssignmentValidator = (function () {
  const R = ValidatorUtil.R;

  function _rules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      employeeId: [R.required('employeeId is required.'), R.string({ min: 3, max: 60 })],
      role: [
        R.required('role is required.'),
        R.enum(enumValues(ASSIGNMENT_ROLE), 'Invalid assignment role.'),
      ],
      assignmentStatus: [R.enum(enumValues(ASSIGNMENT_STATUS), 'Invalid assignment status.')],
      allocationPercentage: [
        R.required('Allocation is required.'),
        R.number({ min: 0.01, max: 100 }),
      ],
      startDate: [R.required('Start date is required.'), R.date()],
      endDate: [
        R.required('End date is required.'),
        R.date(),
        R.dateAfterOrEqual('startDate', 'End date must be on or after start date.'),
      ],
      remarks: [R.string({ max: 500 })],
    };
    if (partial) {
      Object.keys(r).forEach(function (k) {
        if (!(k in partial)) delete r[k];
      });
    }
    return r;
  }

  return {
    validateCreate: function (payload) { ValidatorUtil.assert(_rules(), payload); },
    validateUpdate: function (payload) {
      const { id: _id, projectId: _pid, employeeId: _eid, ...patch } = payload;
      ValidatorUtil.assert(_rules(patch), patch);
    },
  };
})();
