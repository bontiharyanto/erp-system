/**
 * ClientValidator — payload rules for client CRUD.
 *
 * `clientCode` is server-generated on create and immutable on update, so it is
 * not exposed to the client payload. `contactPersonEmail` is optional but
 * validated as an email when supplied.
 */

const ClientValidator = (function () {
  const R = ValidatorUtil.R;

  function _rules(partial) {
    const r = {
      companyName: [R.required('Company name is required.'), R.string({ min: 2, max: 200 })],
      industry: [R.string({ max: 100 })],
      address: [R.string({ max: 300 })],
      city: [R.string({ max: 100 })],
      country: [R.string({ max: 100 })],
      contactPersonName: [R.string({ max: 100 })],
      contactPersonEmail: [R.email(), R.string({ max: 120 })],
      contactPersonPhone: [R.phone(), R.string({ max: 40 })],
      contractInfo: [R.string({ max: 500 })],
      notes: [R.string({ max: 2000 })],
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
      const { id: _id, clientCode: _cc, ...patch } = payload;
      ValidatorUtil.assert(_rules(patch), patch);
    },
  };
})();
