/**
 * Validators for the auth surface. Each returns nothing on success and
 * throws ValidationError with per-field messages on failure.
 */

const AuthValidator = (function () {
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

  function validateSetTheme(payload) {
    ValidatorUtil.assert(
      {
        theme: [
          R.required('Theme is required.'),
          R.enum(['light', 'dark', 'auto'], 'Theme must be one of light, dark, auto.'),
        ],
      },
      payload
    );
  }

  return {
    validateLogin: validateLogin,
    validateForgot: validateForgot,
    validateReset: validateReset,
    validateChangePassword: validateChangePassword,
    validateSetTheme: validateSetTheme,
  };
})();
