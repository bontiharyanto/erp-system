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
