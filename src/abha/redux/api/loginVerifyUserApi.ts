import { RootState } from "../../../store/store";
import {
  BASE_URL_API,
  getErrorMessage,
} from "../../utils/helpers";
import { showToast } from "../../utils/toast";
import { setTToken } from "../slices/abhaSlice";
import { baseApi } from "./baseApi";
import { API_BOOL, END_POINTS } from "./end_points";

const MOCK_LOGIN_VERIFY_USER = API_BOOL;

export interface LoginVerifyUserPayload {
  ABHANumber: string;
  txnId: string;
}

export const loginVerifyUserApi =
  baseApi.injectEndpoints({
    endpoints: (builder) => ({
      loginVerifyUser: builder.mutation<
        any,
        LoginVerifyUserPayload
      >({
        async queryFn(
          body,
          _api,
          _extraOptions,
          baseQuery
        ) {
          const state = _api.getState() as RootState;
          const xtoken = state.abha?.tToken;

          console.log(
            "Request URL =>",
            END_POINTS.loginVerifyUser
          );

          console.log(
            "Request Method => POST"
          );

          if (MOCK_LOGIN_VERIFY_USER) {
            return {
              data: {
                token: "mock_user_token",
                expiresIn: 1800,
                refreshToken:
                  "mock_refresh_token",
                refreshExpiresIn: 1296000,
              },
            };
          }

          if (!xtoken) {
            return {
              error: {
                status: "CUSTOM_ERROR",
                error: "ABHA login token is missing. Verify the OTP again.",
              },
            };
          }

          return await baseQuery({
            url: `${BASE_URL_API}${END_POINTS.loginVerifyUser}`,
            method: "POST",
            body,
             headers: {
                "T-token":
                  `Bearer ${xtoken}`
              }
          });
        },

        async onQueryStarted(
          _arg,
          {
            queryFulfilled,
            dispatch
          }
        ) {
          console.log(
            "========== LOGIN VERIFY USER onQueryStarted =========="
          );

          try {
            const result =
              await queryFulfilled;

            const { data } = result;

            if (data?.token) {
              console.log(
                "User Login Verified Successfully"
              );
              dispatch(setTToken(data.token))
              // dispatch(setRToken(data.refreshToken))
            }
          } catch (error: any) {
            showToast(
              "error",
              "User Verification Failed",
              getErrorMessage(error)
            );

            console.log(
              "========== LOGIN VERIFY USER ERROR =========="
            );

          }
        },
      }),
    }),
  });

export const {
  useLoginVerifyUserMutation,
} = loginVerifyUserApi;


export const getLoginVerifyUserPayload = (
  abhaNumber: string,
  txnId: string
): LoginVerifyUserPayload => ({
  ABHANumber: abhaNumber,
  txnId,
});
