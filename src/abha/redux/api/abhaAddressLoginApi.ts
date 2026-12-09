import {
  BASE_URL_API,
  getErrorMessage,
} from "../../utils/helpers";

import { showToast } from "../../utils/toast";
import { setTxnId } from "../slices/abhaSlice";
import { baseApi } from "./baseApi";
import { API_BOOL, END_POINTS } from "./end_points";


const MOCK_ABHA_ADDRESS_REQUEST_OTP = API_BOOL;


export interface AbhaAddressRequestOtpPayload {

  scope: string[];
  loginHint: string;
  loginId: string;
  otpSystem: string; 

}



export const abhaAddressLoginApi =
  baseApi.injectEndpoints({

    endpoints: (builder) => ({


      abhaAddressRequestOtp:

        builder.mutation<
          any,
          AbhaAddressRequestOtpPayload
        >({

          async queryFn(
            body,
            _api,
            _extraOptions,
            baseQuery
          ) {

            // MOCK RESPONSE

            if(
              MOCK_ABHA_ADDRESS_REQUEST_OTP
            ) {


              return {

                data: {

                  txnId:
                    "c529c3f6-41fa-4c79-980a-fc42390b44ee",

                  message:
                    "OTP sent successfully"

                }

              };


            }



            // ACTUAL API

            return await baseQuery({

              url:
                `${BASE_URL_API}${END_POINTS.abhaAddressRequestOtp}`,

              method:
                "POST",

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
              const result =
                await queryFulfilled;
              const {
                data
              } = result;



              if(
                data?.txnId
              ) {


                dispatch(
                  setTxnId(
                    data.txnId
                  )
                );
              }



            } catch(error:any) {


              showToast(
                "error",
                "ABHA Address OTP Failed",
                getErrorMessage(error)
              );


            }


          },


        }),


    }),


  });



export const {

  useAbhaAddressRequestOtpMutation,

} = abhaAddressLoginApi;