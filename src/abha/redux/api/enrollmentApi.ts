import { BASE_URL_API, getErrorMessage } from "../../utils/helpers";
import { showToast } from "../../utils/toast";
import { setTxnId } from "../slices/abhaSlice";
import { baseApi } from "./baseApi";
import { API_BOOL, END_POINTS } from "./end_points";

const MOCK_ENROLLMENT_OTP = API_BOOL;

export interface EnrollmentRequestOtpPayload {
  scope: string[];
  loginHint: string;
  loginId: string;
  otpSystem: string;
  txnId?: string;
}

export const enrollmentApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    enrollmentRequestOtp: builder.mutation<
      any,
      EnrollmentRequestOtpPayload
    >({
      async queryFn(
        body,
        _api,
        _extraOptions,
        baseQuery
      ) {
        // MOCK RESPONSE
        if (MOCK_ENROLLMENT_OTP) {
          return {
            data: {
              txnId:
                "37d8d312-35a0-41e7-a6e4-1074eb18a5fa",
              message:
                "OTP sent to Aadhaar registered mobile number ending with ******0903",
            },
          };
        }

        // ACTUAL API CALL
        return await baseQuery({
          url: `${BASE_URL_API}${END_POINTS.enrollmentRequestOtp}`,
          method: "POST",
          body,
        });
      },

      async onQueryStarted(
        _arg,
        {
          dispatch,
          queryFulfilled,
        }
      ) {
        try {
          const { data } = await queryFulfilled;

          if (data?.txnId) {
            dispatch(setTxnId(data.txnId));
          }
        } catch (error) {
          showToast(
            "error",
            "Enrollment Failed",
            getErrorMessage(error)
          );
        }
      },
    }),
  }),
});

 export const getEnrollmentPayload = (
  enrollmentType: string,
  encryptedValue: string,
  txnId?: string
): EnrollmentRequestOtpPayload => {
  switch (enrollmentType) {
    case "Aadhaar Number":
      return {
        txnId: "",
        scope: ["abha-enrol"],
        loginHint: "aadhaar",
        loginId: encryptedValue,
        otpSystem: "aadhaar",
      };

    case "Mobile Number":
      return {
        txnId,
        scope: [
          "abha-enrol",
          "mobile-verify",
        ],
        loginHint: "mobile",
        loginId: encryptedValue,
        otpSystem: "abdm",
      };

    case "DL Flow":
      return {
        scope: [
          "abha-enrol",
          "mobile-verify",
          "dl-flow",
        ],
        loginHint: "mobile",
        loginId: encryptedValue,
        otpSystem: "abdm",
      };

        case "ABHA Address":
      return {
        scope: [
          "abha-address-login",
        "aadhaar-verify"
        ],
        loginHint: "abha-address",
        loginId: encryptedValue,
        otpSystem: "aadhaar",
      };
    default:
      throw new Error(
        `Unsupported enrollmentType: ${enrollmentType}`
      );
  }
};

export const {
  useEnrollmentRequestOtpMutation,
} = enrollmentApi;

// 