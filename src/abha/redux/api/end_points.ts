export const END_POINTS = {
  certificate: 'profile/public/certificate',
  sessions: 'sessions',
  requestOtp:
    "profile/login/request/otp",
  verifyOtp:
    "profile/login/verify", 
  enrollmentRequestOtp:
    "enrollment/request/otp",
  enrolByAadhaar:
    "enrollment/enrol/byAadhaar",
  authByAbdm:
    "enrollment/auth/byAbdm",
  requestEmailVerificationLink:
    "profile/account/request/emailVerificationLink",
  enrolSuggestion:
    "enrollment/enrol/suggestion",
  enrolAbhaAddress:
    "enrollment/enrol/abha-address",
  profileAccount: "profile/account",
  dlEnrollmentRequestOtp:
    "enrollment/request/otp",
  loginVerifyUser: 'profile/login/verify/user',
  profileQrCode: "profile/account/qrCode",
  profileAbhaCard: "profile/account/abha-card",
  searchAbhaAddress: "phr/web/login/abha/search",
  abhaAddressRequestOtp: "phr/web/login/abha/request/otp",
  abhaAddressVerifyOtp: "phr/web/login/abha/verify",
  profileByToken: "phr/web/login/profile/abha-profile",
  phrProfileQrCode: "phr/web/login/profile/abha/qr-code",
  phrProfileCard: "phr/web/login/profile/abha/phr-card",
  generateLinkToken: 'token/generate-token',
  linkCareContext: "link/carecontext",
  notifyLinkContext: "link/context/notify",
  consentRequestInit: "request/init"
}

export const API_BOOL = false;