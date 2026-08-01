/**
 * ClientAuthValidator — Phase 3c-α (Client Portal MVP).
 *
 * Mirrors the shape of AuthValidator so both auth surfaces enforce
 * identical password-strength / email-shape rules. Keeping the two
 * validators separate (rather than reusing AuthValidator directly)
 * makes it trivial to relax or tighten policies on the client-facing
 * side without touching staff auth — e.g. we may later add captcha
 * enforcement on portal login only.
 */

const ClientAuthValidator = (function () {
  const R = ValidatorUtil.R;

  function validateLogin(payload) {
    ValidatorUtil.assert(
      {
        email: [R.required('Email is required.'), R.email(), R.string({ max: 255 })],
        password: [R.required('Password is required.'), R.string({ min: 1, max: 200 })],
      },
      payload
    );
  }

  function validateForgot(payload) {
    ValidatorUtil.assert(
      {
        email: [R.required('Email is required.'), R.email()],
      },
      payload
    );
  }

  function validateReset(payload) {
    ValidatorUtil.assert(
      {
        email: [R.required(), R.email()],
        token: [R.required('Reset token missing.'), R.string({ min: 32, max: 128 })],
        newPassword: [R.password()],
      },
      payload
    );
  }

  function validateChangePassword(payload) {
    ValidatorUtil.assert(
      {
        oldPassword: [R.required('Current password is required.')],
        newPassword: [R.password()],
      },
      payload
    );
    if (payload.oldPassword === payload.newPassword) {
      throw ValidationError('The new password must differ from the current one.', {
        newPassword: 'The new password must differ from the current one.',
      });
    }
  }

  return {
    validateLogin: validateLogin,
    validateForgot: validateForgot,
    validateReset: validateReset,
    validateChangePassword: validateChangePassword,
  };
})();
