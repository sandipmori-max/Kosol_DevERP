import { BASE_URL_API, getErrorMessage } from "../../utils/helpers";
import { showToast } from "../../utils/toast";
import { setTxnId } from "../slices/abhaSlice";
import { baseApi } from "./baseApi";
import { API_BOOL, END_POINTS } from "./end_points";

const MOCK_REQUEST_OTP = API_BOOL;

export interface RequestOtpPayload {
  scope: string[];
  loginHint: string;
  loginId: string;
  otpSystem: string;
  txnId?: string;
}

export const loginApi = baseApi.injectEndpoints({
  endpoints: builder => ({
    requestOtp: builder.mutation<
      any,
      RequestOtpPayload
    >({
      async queryFn(
        body,
        _api,
        _extraOptions,
        baseQuery
      ) {
        // MOCK RESPONSE
        if (MOCK_REQUEST_OTP) {
          return {
            data: {
              txnId:
                "898bc1ee-ebf0-4a86-86e9-ec727fe1476c",
              message:
                "OTP sent to mobile number ending with ******1670",
            },
          };
        }

        // ACTUAL API CALL
        return await baseQuery({
          url: `${BASE_URL_API}${END_POINTS.requestOtp}`,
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
        } catch (error: any) {
          showToast(
            "error",
            "Login Failed",
            getErrorMessage(error)
          );
        }
      },
    }),
  }),
});

export const getPayload = (
  loginType: string,
  encryptedValue: string,
  txnId?: string
): RequestOtpPayload => {
  switch (loginType) {
    case "Mobile Number":
      return {
        scope: [
          "abha-login",
          "mobile-verify",
        ],
        loginHint: "mobile",
        loginId: encryptedValue,
        otpSystem: "abdm",
      };

    case "ABHA Number":
      return {
        scope: [
          "abha-login",
          "mobile-verify",
        ],
        loginHint:
          "abha-number",
        loginId: encryptedValue,
        otpSystem: "abdm",
      };

    case "Aadhaar Number":
      return {
        scope: [
          "abha-login",
          "aadhaar-verify",
        ],
        loginHint: "aadhaar",
        loginId: encryptedValue,
        otpSystem: "aadhaar",
      };

       


    case "Find ABHA":
      return {
        txnId,
        scope: [
          "abha-login",
          "search-abha",
          "mobile-verify",
        ],
        loginHint: "index",
        loginId: encryptedValue,
        otpSystem: "abdm",
      };

    default:
      throw new Error(
        `Unsupported loginType: ${loginType}`
      );
  }
};

export const {
  useRequestOtpMutation,
} = loginApi;