import { BASE_URL_API, getErrorMessage } from "../../utils/helpers";
import { showToast } from "../../utils/toast";
import { baseApi } from "./baseApi";
import { API_BOOL, END_POINTS } from "./end_points";

const MOCK_AUTH_BY_ABDM = API_BOOL;

export interface AuthByAbdmPayload {
  scope: string[];

  authData: {
    authMethods: string[];

    otp: {
      timeStamp: string;
      txnId: string;
      otpValue: string;
    };
  };
}

export const authByAbdmApi =
  baseApi.injectEndpoints({
    endpoints: (builder) => ({
      authByAbdm:
        builder.mutation<
          any,
          AuthByAbdmPayload
        >({
          async queryFn(
            body,
            _api,
            _extraOptions,
            baseQuery
          ) {
            // MOCK RESPONSE
            if (
              MOCK_AUTH_BY_ABDM
            ) {
              return {
                data: {
                  txnId:
                    "23acf181-339d-4771-b532-5c5df4a28d19",

                  authResult:
                    "success",

                  message:
                    "Mobile number is now successfully linked to your Account",

                  accounts: [
                    {
                      ABHANumber:
                        "91-7561-4088-XXXX",
                    },
                  ],
                },
              };
            }

            // ACTUAL API
            return await baseQuery({
              url: `${BASE_URL_API}${END_POINTS.authByAbdm}`,
              method: "POST",
              body,
            });
          },

          async onQueryStarted(
            _arg,
            {
              queryFulfilled,
            }
          ) {
            try {
              const { data } = await queryFulfilled;

              if (
                data?.authResult ===
                "success"
              ) {
                showToast(
                  "success",
                  "Success",
                  data?.message
                );
              }
            } catch (
              error
            ) {
              showToast(
                "error",
                "Mobile Verification Failed",
                getErrorMessage(
                  error
                )
              );
            }
          },
        }),
    }),
  });

export const getAuthByAbdmPayload =
  (
    txnId: string,
    encryptedOtp: string
  ): AuthByAbdmPayload => ({
    scope: [
      "abha-enrol",
      "mobile-verify",
    ],

    authData: {
      authMethods: [
        "otp",
      ],

      otp: {
        timeStamp:
          new Date()
            .toISOString()
            .replace(
              "T",
              " "
            )
            .substring(
              0,
              19
            ),

        txnId,

        otpValue:
          encryptedOtp,
      },
    },
  });

export const {
  useAuthByAbdmMutation,
} = authByAbdmApi;