/**
 * ProjectValidator + MilestoneValidator.
 *
 * Project rules enforce enum whitelists (status, type, priority), sensible
 * bounds on contract value / progress, and the "endDate ≥ startDate"
 * invariant. Milestones live under a parent project and inherit its date
 * range check — the service layer enforces the parent-window check because
 * it needs the parent project loaded.
 */

const ProjectValidator = (function () {
  const R = ValidatorUtil.R;

  function _rules(partial) {
    const r = {
      name: [R.required('Project name is required.'), R.string({ min: 3, max: 200 })],
      clientId: [R.required('Client is required.'), R.string({ min: 3, max: 60 })],
      projectType: [
        R.required('Project type is required.'),
        R.enum(enumValues(PROJECT_TYPE), 'Invalid project type.'),
      ],
      priority: [R.enum(enumValues(PROJECT_PRIORITY), 'Invalid priority.')],
      status: [R.enum(enumValues(PROJECT_STATUS), 'Invalid status.')],
      location: [R.string({ max: 200 })],
      startDate: [R.required('Start date is required.'), R.date()],
      endDate: [
        R.required('End date is required.'),
        R.date(),
        R.dateAfterOrEqual('startDate', 'End date must be on or after start date.'),
      ],
      contractValue: [R.currency({ max: 1e15 })],
      currency: [R.string({ max: 8 })],
      progress: [R.number({ min: 0, max: 100 })],
      managerId: [R.string({ max: 60 })],
      description: [R.string({ max: 2000 })],
      notes: [R.string({ max: 2000 })],
      syncCalendar: [R.boolean()],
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
      const { id: _id, projectNumber: _pn, ...patch } = payload;
      ValidatorUtil.assert(_rules(patch), patch);
    },
  };
})();

const MilestoneValidator = (function () {
  const R = ValidatorUtil.R;

  function _rules(partial) {
    const r = {
      projectId: [R.required('projectId is required.'), R.string({ min: 3, max: 60 })],
      name: [R.required('Milestone name is required.'), R.string({ min: 2, max: 200 })],
      description: [R.string({ max: 1000 })],
      dueDate: [R.required('Due date is required.'), R.date()],
      status: [R.enum(enumValues(MILESTONE_STATUS), 'Invalid milestone status.')],
      weight: [R.number({ min: 0, max: 100 })],
      order: [R.number({ integer: true, min: 0, max: 999 })],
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
      const { id: _id, projectId: _pid, ...patch } = payload;
      ValidatorUtil.assert(_rules(patch), patch);
    },
  };
})();
