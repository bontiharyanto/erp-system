/**
 * Employee validation rules. Runs at the service boundary.
 *
 * The employee record's driveFolderId and audit fields are set by the
 * service layer, never by the client, so they are omitted from client-facing
 * validation.
 */

const EmployeeValidator = (function () {
  const R = ValidatorUtil.R;

  function _baseRules() {
    return {
      firstName: [R.required('First name is required.'), R.string({ min: 1, max: 60 })],
      lastName: [R.required('Last name is required.'), R.string({ min: 1, max: 60 })],
      email: [R.required('Email is required.'), R.email(), R.string({ max: 255 })],
      phone: [R.phone()],
      departmentId: [R.required('Department is required.'), R.string({ min: 3, max: 50 })],
      positionId: [R.required('Position is required.'), R.string({ min: 3, max: 50 })],
      joinDate: [R.required('Join date is required.'), R.date()],
      // Optional at the shape level; the contract-vs-endDate coherence
      // rule is enforced in _assertContractDates below.
      endDate: [R.date()],
      employmentStatus: [
        R.required('Employment status is required.'),
        R.enum(enumValues(EMPLOYMENT_STATUS)),
      ],
      availabilityStatus: [R.enum(enumValues(AVAILABILITY_STATUS))],
      emergencyContactName: [R.string({ max: 120 })],
      emergencyContactPhone: [R.phone()],
      notes: [R.string({ max: 1000 })],
    };
  }

  function validateCreate(payload) {
    ValidatorUtil.assert(_baseRules(), payload);
    _assertSkillsShape(payload);
    _assertContractDates(payload);
  }

  function validateUpdate(payload) {
    // Update accepts partial patches, so we clone the rule set and drop
    // `required()` for fields the caller did not send.
    const rules = _baseRules();
    Object.keys(rules).forEach(function (field) {
      if (!(field in payload)) delete rules[field];
    });
    ValidatorUtil.assert(rules, payload);
    _assertSkillsShape(payload);
    _assertContractDates(payload);
  }

  /**
   * Enforce contract-date invariants at the service boundary.
   *
   * Rules:
   *   1. If employmentStatus is anything OTHER than 'Permanent' —
   *      i.e. Contract, Probation, or Intern — endDate is REQUIRED.
   *      Every fixed-term arrangement must have an explicit expiry so
   *      the reminder sweep has something to fire on and HR always
   *      knows when the engagement lapses.
   *   2. When both joinDate and endDate are present, endDate must be
   *      strictly after joinDate. Same-day terms are almost always a
   *      data-entry mistake.
   *   3. When employmentStatus === 'Permanent', an endDate is not
   *      meaningful. The service layer clears any value the client may
   *      have sent (see EmployeeService.create/update), so we accept
   *      it silently here rather than rejecting.
   *
   * Field-level errors surface under `endDate` so the modal can
   * highlight the correct input.
   */
  function _assertContractDates(payload) {
    const status = payload.employmentStatus;
    const joinDate = payload.joinDate;
    const endDate = payload.endDate;

    if (status && status !== EMPLOYMENT_STATUS.PERMANENT) {
      if (!endDate) {
        throw ValidationError('End date is required.', {
          endDate: 'End date is required for ' + _statusLabelEn(status) + ' employment.',
        });
      }
    }

    if (joinDate && endDate) {
      const jd = Date.parse(String(joinDate));
      const ed = Date.parse(String(endDate));
      if (!isNaN(jd) && !isNaN(ed) && ed <= jd) {
        throw ValidationError('Invalid employment dates.', {
          endDate: 'End date must be after the join date.',
        });
      }
    }
  }

  function _statusLabelEn(status) {
    switch (status) {
      case EMPLOYMENT_STATUS.CONTRACT:  return 'contract';
      case EMPLOYMENT_STATUS.PROBATION: return 'probation';
      case EMPLOYMENT_STATUS.INTERN:    return 'internship';
      default: return 'fixed-term';
    }
  }

  function _assertSkillsShape(payload) {
    ['skills', 'certificates'].forEach(function (field) {
      if (payload[field] === undefined) return;
      const arr = payload[field];
      if (!Array.isArray(arr)) {
        throw ValidationError('Invalid value.', {
          [field]: 'Must be a list of strings.',
        });
      }
      arr.forEach(function (item) {
        if (typeof item !== 'string' || item.length > 80) {
          throw ValidationError('Invalid value.', {
            [field]: 'Each entry must be a string ≤ 80 characters.',
          });
        }
      });
    });
  }

  return {
    validateCreate: validateCreate,
    validateUpdate: validateUpdate,
  };
})();
