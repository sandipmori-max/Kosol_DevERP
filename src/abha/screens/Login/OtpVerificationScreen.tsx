import React, {
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  SafeAreaView,
  View,
  Text,
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Keyboard,
  Animated,
} from 'react-native';
import {
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import MaterialIcons from '@react-native-vector-icons/material-icons';
import { getLoginVerifyPayload, useLoginVerifyMutation } from '../../redux/api/loginVerifyApi';
import { useDispatch, useSelector } from 'react-redux';
import { encryptData } from '../../utils/encrypt';
import { getPayload, useRequestOtpMutation } from '../../redux/api/loginApi';
import { hideLoader, showLoader } from '../../redux/slices/loaderSlice';
import { showToast } from '../../utils/toast';
import { getLoginVerifyUserPayload, useLoginVerifyUserMutation } from '../../redux/api/loginVerifyUserApi';
import { useLazyProfileAccountQuery } from '../../redux/api/profileAccountApi';
import { setRToken, setTToken, setTxnId } from '../../redux/slices/abhaSlice';
import { useSavePageMutation } from '../../redux/api/savePageApi'; 
import { getPageListPayload, useGetPageListMutation } from '../../redux/api/getPageList';
import { useAbhaAddressRequestOtpMutation } from '../../redux/api/abhaAddressLoginApi';
import { useAbhaAddressVerifyOtpMutation } from '../../redux/api/abhaAddressVerifyApi';
import { useLazyAbhaProfileQuery } from '../../redux/api/profileByTokenApi';
import { ERP_COLOR_CODE } from '../../../utils/constants';
import AccountList, { type AbhaAccount } from './AccountList';
import { BASE_URL_API, generateGUID, getErrorMessage } from '../../utils/helpers';
import { END_POINTS } from '../../redux/api/end_points';
import { useCreateSessionMutation } from '../../redux/api/sessionApi';
import {
  logAbhaApiRequest,
  logAbhaApiResponse,
} from '../../utils/apiLogging';

const normalizeAbhaAccounts = (value: unknown): AbhaAccount[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  const accounts = value.reduce<AbhaAccount[]>((normalized, candidate) => {
    if (!candidate || typeof candidate !== 'object') {
      return normalized;
    }

    const account = candidate as Record<string, unknown>;
    const abhaNumber =
      account.ABHANumber ?? account.abhaNumber;
    if (typeof abhaNumber !== 'string' || !abhaNumber.trim()) {
      return normalized;
    }

    const normalizedNumber = abhaNumber.trim();
    if (
      normalized.some(
        existing => existing.ABHANumber.toLowerCase() === normalizedNumber.toLowerCase(),
      )
    ) {
      return normalized;
    }

    const textValue = (...values: unknown[]) =>
      values.find((item): item is string => typeof item === 'string' && !!item.trim())?.trim();

    normalized.push({
      ABHANumber: normalizedNumber,
      preferredAbhaAddress: textValue(
        account.preferredAbhaAddress,
        account.abhaAddress,
      ),
      name: textValue(account.name, account.fullName),
      gender: textValue(account.gender),
      dob: textValue(account.dob, account.dateOfBirth),
      status: textValue(account.status),
      profilePhoto: textValue(account.profilePhoto),
    });

    return normalized;
  }, []);

  return accounts;
};

const matchesAbhaNumber = (selected: string, actual: string): boolean => {
  const selectedNumber = selected.replace(/[^0-9X]/gi, '').toUpperCase();
  const actualNumber = actual.replace(/[^0-9X]/gi, '').toUpperCase();

  if (selectedNumber.length !== actualNumber.length) {
    return false;
  }

  let comparedDigits = 0;
  for (let index = 0; index < selectedNumber.length; index += 1) {
    const selectedDigit = selectedNumber[index];
    const actualDigit = actualNumber[index];
    if (selectedDigit === 'X' || actualDigit === 'X') {
      continue;
    }
    if (selectedDigit !== actualDigit) {
      return false;
    }
    comparedDigits += 1;
  }

  return comparedDigits > 0;
};

const OtpVerificationScreen = () => {
  const navigation = useNavigation<any>();
  const dispatch = useDispatch()

  const [savePage] =
    useSavePageMutation();
  const [getPageList] = useGetPageListMutation();

  const [
    abhaAddressRequestOtp
  ] = useAbhaAddressRequestOtpMutation();

  const route = useRoute<any>();
  const publicKey = useSelector(
    (state: any) => state.abhaauth.publicKey
  );
  const xtoken = useSelector(
    (state: any) => state.abha.tToken
  );
  const token = useSelector(
    (state: any) => state.abhaauth.accessToken
  );
  const txnId = useSelector(
    (state: any) => state.abha.txnId
  );

  const [loginVerify, { isLoading }] =
    useLoginVerifyMutation();

  const [requestOtp] = useRequestOtpMutation();
  const [
    loginVerifyUser,
    { isLoading: isVerifyingSelectedAccount },
  ] = useLoginVerifyUserMutation();

  const [
    getProfileAccount,
    { isFetching: isLoadingProfileAccount },
  ] = useLazyProfileAccountQuery();
  const [
    getAbhaProfile,
  ] = useLazyAbhaProfileQuery();

  const [abhaAccounts, setAbhaAccounts] = useState<AbhaAccount[]>([]);
  const [showAbhaAccount, setShowAbhaAccount] = useState(false);
  const [selectedAccount, setSelectedAccount] = useState<AbhaAccount | null>(null);
  const [requiresAccountVerification, setRequiresAccountVerification] = useState(false);

  const activeUser = useSelector(
    (state: any) => state.auth.user
  );
  const {
    loginType = '',
    loginValue = '',
    validationMethod = '',
    result,
    payload,
    otpMethod
  } = route?.params || {};

  const [otpTxnId, setOtpTxnId] = useState(
    result?.txnId ?? route?.params?.txnId ?? txnId,
  );
  const [otp, setOtp] = useState('');
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingOtp, setIsResendingOtp] = useState(false);
  const [isContinuingAccount, setIsContinuingAccount] = useState(false);
  const resendIntervalSeconds = loginType === 'ABHA Address' ? 60 : 120;
  const [timer, setTimer] = useState(resendIntervalSeconds);
  const [resendCount, setResendCount] = useState(0);
  const inputRef = useRef<TextInput>(null);
  const otpVerificationInProgress = useRef(false);
  const otpResendInProgress = useRef(false);
  const accountContinueInProgress = useRef(false);

  const [
    verifyAbhaOtp
  ] = useAbhaAddressVerifyOtpMutation();
  const [
    createSession
  ] = useCreateSessionMutation();
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (timer <= 0) {
      return;
    }

    const interval = setInterval(() => {
      setTimer(prev => prev - 1);
    }, 1000);

    return () => clearInterval(interval);
  }, [timer]);


  const handleResend = async () => {
    if (otpVerificationInProgress.current || otpResendInProgress.current) {
      return;
    }
    if (resendCount >= 2 || timer > 0) {
      return;
    }

    otpResendInProgress.current = true;
    setIsResendingOtp(true);
    setOtp('');
    setResendCount(prev => prev + 1);
    dispatch(showLoader());
    try {
      await createSession()
        .unwrap();

      const result = loginType === 'ABHA Address'
        ? await abhaAddressRequestOtp(payload).unwrap()
        : await requestOtp(
            getPayload(
              loginType === 'Forgot ABHA Number' ? validationMethod : loginType,
              encryptData(loginValue, publicKey),
              otpTxnId,
            ),
          ).unwrap();

      if (!result?.txnId) {
        throw new Error("ABDM did not return an OTP transaction ID.");
      }
      dispatch(setTxnId(result.txnId));
      setOtpTxnId(result.txnId);
      setTimer(resendIntervalSeconds);
      showToast(
        "success",
        result?.message || "OTP sent successfully"
      );
    } catch (error) {
      showToast("error", "Could not resend OTP.");
    } finally {
      otpResendInProgress.current = false;
      setIsResendingOtp(false);
      dispatch(hideLoader());
    }
  };

  const getProfileQrCode = async (
    endpoints: string,
    profileToken: string | null = xtoken,
  ) => {
    try {
      const requestUrl = `${BASE_URL_API}${endpoints}`;
      logAbhaApiRequest("GET", requestUrl);
      const response = await fetch(
        requestUrl,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "X-token": `Bearer ${profileToken}`,
            "REQUEST-ID": generateGUID(),
            "TIMESTAMP": new Date().toISOString(),
          },
        }
      );

      logAbhaApiResponse("GET", requestUrl, response.status, response.ok);
      if (!response.ok) {
        throw new Error("ABHA profile document request failed.");
      }

      const contentType = response.headers.get("content-type");

      if (
        contentType?.includes("image")
      ) {

        const buffer = await response.arrayBuffer();

        const bytes = new Uint8Array(buffer);


        let binary = "";

        bytes.forEach((byte) => {
          binary += String.fromCharCode(byte);
        });


        const base64 = `data:${contentType};base64,${btoa(binary)}`;

        return base64;

      }


      const text = await response.text();

      return text;


    } catch (error) {

      throw error;
    }
  };

  const hanldeAbhaProfile = async () => {
    if (!selectedAccount) {
      showToast('error', "Abha selection", 'Please selecte profile')
      return;
    }
    if (accountContinueInProgress.current) {
      return;
    }

    accountContinueInProgress.current = true;
    setIsContinuingAccount(true);
    dispatch(showLoader());
    try {
      if (requiresAccountVerification) {
        const verifiedProfile =
          await loginVerifyUser(
            getLoginVerifyUserPayload(
              selectedAccount.ABHANumber,
              otpTxnId,
            ),
          ).unwrap();
        if (!verifiedProfile?.token) {
          throw new Error("ABHA profile login did not return a user token.");
        }

        dispatch(setTToken(verifiedProfile.token));
      }

      if (loginType === 'ABHA Address' && !xtoken) {
        throw new Error("ABHA address profile token is missing. Verify the OTP again.");
      }
      const res = loginType === 'ABHA Address'
        ? await getAbhaProfile({ json_web_token: xtoken }).unwrap()
        : await getProfileAccount(undefined, false).unwrap();
      const profileAbhaNumber = res?.ABHANumber ?? res?.abhaNumber;
      if (!profileAbhaNumber) {
        throw new Error("ABHA profile could not be loaded.");
      }
      if (!matchesAbhaNumber(selectedAccount.ABHANumber, profileAbhaNumber)) {
        throw new Error("The loaded ABHA profile does not match the selected account.");
      }
      const payloadRow: Record<string, unknown> = {
      "patientabhaid": "",
      "abhanumber": profileAbhaNumber,
      "abhaname": res?.abhaName || res?.abhaAddress || res?.name || res?.fullName,
      "aadharnumber": res?.aadharNumber,
      "firstname": res?.firstName,
      "middlename": res?.middleName,
      "lastname": res?.lastName,
      "fullname": res?.name || res?.fullName,
      "dob": `${res?.yearOfBirth}-${res?.monthOfBirth}-${res?.dayOfBirth}`,
      "yearofbirth": res?.yearOfBirth,
      "monthofbirth": res?.monthOfBirth,
      "dayofbirth": res?.dayOfBirth,
      "gender": res?.gender,
      "mobileno": res?.mobile,
      "address": res?.address,
      "statename": res?.stateName,
      "statecode": res?.stateCode,
      "districtname": res?.districtName,
      "districtcode": res?.districtCode,
      "subdistrictname": res?.subdistrictName,
      "pincode": res?.pincode || res?.pinCode,
      "preferredabhaaddress": res?.preferredAbhaAddress,
      "photo": res?.photo,
      "profilephoto": `profilephoto.jpeg;data:image/jpeg;base64,${res?.profilePhoto}`,
      "kycphoto": `kycphoto.jpeg;data:image/jpeg;base64,${res?.kycPhoto}`,
      "localizedname": res?.localizedDetails?.name,
      "localizedgender": res?.localizedDetails?.gender,
      "localizedtownname": res?.localizedDetails?.townName,
      "localizeddistrictname": res?.localizedDetails?.districtName,
      "localizedvillagename": res?.localizedDetails?.villageName,
      "localizedstatename": res?.localizedDetails?.stateName,
      "phraddress": res?.phraddress,
      "authmethods": res?.authMethods?.join(","),
      "tags": res?.tags,
      "localizedlabels": res?.localizedDetails?.localizedLabels,
      "registrationsource": "",
      "profilestatus": res?.profileStatus,
      "abhatype": res?.abhatype,
      "abhastatus": res?.status,
      "verificationtype": res?.verificationType,
      "verificationstatus": res?.verificationStatus,
      "iskycverified": res?.kycVerified,
      "isnew": res?.isNew,
      "cdt": new Date(),
      "createddate": res?.createdDate,
      "date": res?.createdDate
    }

    try {
      const qrResponse = await getProfileQrCode(
        loginType === 'ABHA Address'
          ? END_POINTS.phrProfileQrCode
          : END_POINTS.profileQrCode,
      );
      payloadRow.qrcode = `qrCode.jpeg; ${qrResponse}`;
    } catch (error) {
      showToast("error", "Could not load ABHA QR code.");
    }

    try {
      const qrResponse = await getProfileQrCode(
        loginType === 'ABHA Address'
          ? END_POINTS.phrProfileCard
          : END_POINTS.profileAbhaCard,
      );
      payloadRow.abhacard = `abhaCard.jpeg; ${qrResponse}`;
    } catch (error) {
      showToast("error", "Could not load ABHA card.");
    }

    const payloadData = {
      token: activeUser?.token,
      page: "PatientABHAProfile",
      data: JSON.stringify(payloadRow),
    };
    const resAbha = await savePage(payloadData).unwrap();
    if (resAbha?.success !== 0) {

      showToast(
        "success",
        resAbha?.message
      );
    navigation.goBack();
    return;
    } else {
      throw new Error(
        resAbha?.message || "The ABHA profile could not be saved.",
      );
    }
    } catch (error) {
      showToast(
        "error",
        "ABHA Profile Failed",
        error instanceof Error ? error.message : "The ABHA profile could not be saved.",
      );
    } finally {
      accountContinueInProgress.current = false;
      setIsContinuingAccount(false);
      dispatch(hideLoader());
    }
  }

  const showAccountSelection = (accounts: AbhaAccount[]) => {
    setAbhaAccounts(accounts);
    setSelectedAccount(null);
    setShowAbhaAccount(true);
  };

  const handleVerify = async () => {
    if (otp.length !== 6) {
      showToast(
        "error",
        "Please enter a valid 6-digit OTP"
      );
      return;
    }
    if (!otpTxnId) {
      showToast(
        "error",
        "OTP transaction is missing. Please request a new OTP.",
      );
      return;
    }
    if (otpVerificationInProgress.current) {
      return;
    }

    otpVerificationInProgress.current = true;
    setIsVerifyingOtp(true);
    dispatch(showLoader());
    if (loginType === 'ABHA Address') {
      try {
        if (otpMethod === 'Aadhaar OTP') {
          await createSession()
            .unwrap();
          const encryptedOtp =
            encryptData(
              otp,
              publicKey,
            );
          const response = await verifyAbhaOtp({
            scope: [
              "abha-address-login",
              "aadhaar-verify"
            ],
            authData: {
              authMethods: [
                "otp"
              ],
              otp: {
                txnId: otpTxnId,
                otpValue:
                  encryptedOtp
              }
            }
          }).unwrap();

          if (response?.authResult === 'success') {
            if (!response?.tokens?.token) {
              throw new Error("ABHA address login did not return a profile token.");
            }
            dispatch(setTToken(response?.tokens.token))

            if (response?.txnId) {
              dispatch(setTxnId(response.txnId));
              setOtpTxnId(response.txnId);
            }
            showToast(
              "success",
              response?.message || "Verification successful"
            );

            const accounts = normalizeAbhaAccounts(response?.users);
            if (accounts.length > 1) {
              showAccountSelection(accounts);
              return;
            }
            const responseProfile: any = await getAbhaProfile({
              json_web_token: response?.tokens?.token,
            }).unwrap();



            const res = responseProfile;
            const profileAbhaNumber = res?.ABHANumber ?? res?.abhaNumber;
            if (
              accounts.length === 1 &&
              profileAbhaNumber &&
              !matchesAbhaNumber(accounts[0].ABHANumber, profileAbhaNumber)
            ) {
              throw new Error("The loaded ABHA profile does not match the verified account.");
            }

            const payloadRow: Record<string, unknown> = {
              "patientabhaid": "",
              "abhanumber": profileAbhaNumber,
              "abhaname": res?.abhaAddress || res?.name || res?.fullName,
              "aadharnumber": res?.aadharNumber,
              "firstname": res?.firstName,
              "middlename": res?.middleName,
              "lastname": res?.lastName,
              "fullname": res?.name || res?.fullName,
              "dob": `${res?.yearOfBirth}-${res?.monthOfBirth}-${res?.dayOfBirth}`,
              "yearofbirth": res?.yearOfBirth,
              "monthofbirth": res?.monthOfBirth,
              "dayofbirth": res?.dayOfBirth,
              "gender": res?.gender,
              "mobileno": res?.mobile,
              "address": res?.address,
              "statename": res?.stateName,
              "statecode": res?.stateCode,
              "districtname": res?.districtName,
              "districtcode": res?.districtCode,
              "subdistrictname": res?.subdistrictName,
              "pincode": res?.pincode || res?.pinCode,
              "preferredabhaaddress": res?.preferredAbhaAddress,
              "photo": res?.photo,
              "profilephoto": `profilephoto.jpeg;data:image/jpeg;base64,${res?.profilePhoto}`,
              "kycphoto": `kycphoto.jpeg;data:image/jpeg;base64,${res?.kycPhoto}`,
              "localizedname": res?.localizedDetails?.name,
              "localizedgender": res?.localizedDetails?.gender,
              "localizedtownname": res?.localizedDetails?.townName,
              "localizeddistrictname": res?.localizedDetails?.districtName,
              "localizedvillagename": res?.localizedDetails?.villageName,
              "localizedstatename": res?.localizedDetails?.stateName,
              "phraddress": res?.phraddress,
              "authmethods": res?.authMethods?.join(","),
              "tags": res?.tags,
              "localizedlabels": res?.localizedDetails?.localizedLabels,
              "registrationsource": "",
              "profilestatus": res?.profileStatus,
              "abhatype": res?.abhatype,
              "abhastatus": res?.status,
              "verificationtype": res?.verificationType,
              "verificationstatus": res?.verificationStatus,
              "iskycverified": res?.kycVerified,
              "isnew": res?.isNew,
              "cdt": new Date(),
              "createddate": res?.createdDate,
              "date": res?.createdDate

            }

            try {
              const qrResponse = await getProfileQrCode(
                END_POINTS.phrProfileQrCode,
                response.tokens.token,
              );
              payloadRow.qrcode = `qrCode.jpeg; ${qrResponse}`;
            } catch (error) {
              showToast("error", "Could not load ABHA QR code.");
            }

            try {
              const qrResponse = await getProfileQrCode(
                END_POINTS.phrProfileCard,
                response.tokens.token,
              );
              payloadRow.abhacard = `abhaCard.jpeg; ${qrResponse}`;
            } catch (error) {
              showToast("error", "Could not load ABHA card.");
            }
            const payloadData = {
              token: activeUser?.token,
              page: "PatientABHAProfile",
              data: JSON.stringify(payloadRow),
            };

            const resAbha = await savePage(payloadData).unwrap();
            if (resAbha?.success === 1) {
              showToast(
                "success",
                resAbha?.message
              );
              navigation.goBack();
              return;
            } else {
              throw new Error(
                resAbha?.message || "The ABHA profile could not be saved.",
              );
            }

          } else {
            showToast(
              "error",
              response?.message || "Invalid OTP"
            );
          }

        } else if (otpMethod === 'Mobile OTP') {
          await createSession()
            .unwrap();
          const encryptedOtp =
            encryptData(
              otp,
              publicKey,
            );
          const response = await verifyAbhaOtp({
            scope: [
              "abha-address-login",
              "mobile-verify"
            ],
            authData: {
              authMethods: [
                "otp"
              ],
              otp: {
                txnId: otpTxnId,
                otpValue:
                  encryptedOtp
              }
            }
          }).unwrap();

          if (response?.authResult === 'success') {
            if (!response?.tokens?.token) {
              throw new Error("ABHA address login did not return a profile token.");
            }
            showToast(
              "success",
              response?.message || "Verification successful"
            );
            dispatch(setTToken(response?.tokens.token))
            if (response?.txnId) {
              dispatch(setTxnId(response.txnId));
              setOtpTxnId(response.txnId);
            }

            const accounts = normalizeAbhaAccounts(response?.users);
            if (accounts.length > 1) {
              showAccountSelection(accounts);
              return;
            }
            const responseProfile: any =
              await getAbhaProfile({
                json_web_token: response?.tokens?.token,
              }).unwrap();

            const res = responseProfile;
            const profileAbhaNumber = res?.ABHANumber ?? res?.abhaNumber;
            if (
              accounts.length === 1 &&
              profileAbhaNumber &&
              !matchesAbhaNumber(accounts[0].ABHANumber, profileAbhaNumber)
            ) {
              throw new Error("The loaded ABHA profile does not match the verified account.");
            }

            const payloadRow: Record<string, unknown> = {
              "patientabhaid": "",
              "abhanumber": profileAbhaNumber,
              "abhaname": res?.abhaAddress || res?.name || res?.fullName,
              "aadharnumber": res?.aadharNumber,
              "firstname": res?.firstName,
              "middlename": res?.middleName,
              "lastname": res?.lastName,
              "fullname": res?.name || res?.fullName,
              "dob": `${res?.yearOfBirth}-${res?.monthOfBirth}-${res?.dayOfBirth}`,
              "yearofbirth": res?.yearOfBirth,
              "monthofbirth": res?.monthOfBirth,
              "dayofbirth": res?.dayOfBirth,
              "gender": res?.gender,
              "mobileno": res?.mobile,
              "address": res?.address,
              "statename": res?.stateName,
              "statecode": res?.stateCode,
              "districtname": res?.districtName,
              "districtcode": res?.districtCode,
              "subdistrictname": res?.subdistrictName,
              "pincode": res?.pincode || res?.pinCode,
              "preferredabhaaddress": res?.preferredAbhaAddress,
              "photo": res?.photo,
              "profilephoto": `profilephoto.jpeg;data:image/jpeg;base64,${res?.profilePhoto}`,
              "kycphoto": `kycphoto.jpeg;data:image/jpeg;base64,${res?.kycPhoto}`,
              "localizedname": res?.localizedDetails?.name,
              "localizedgender": res?.localizedDetails?.gender,
              "localizedtownname": res?.localizedDetails?.townName,
              "localizeddistrictname": res?.localizedDetails?.districtName,
              "localizedvillagename": res?.localizedDetails?.villageName,
              "localizedstatename": res?.localizedDetails?.stateName,
              "phraddress": res?.phraddress,
              "authmethods": res?.authMethods?.join(","),
              "tags": res?.tags,
              "localizedlabels": res?.localizedDetails?.localizedLabels,
              "registrationsource": "",
              "profilestatus": res?.profileStatus,
              "abhatype": res?.abhatype,
              "abhastatus": res?.status,
              "verificationtype": res?.verificationType,
              "verificationstatus": res?.verificationStatus,
              "iskycverified": res?.kycVerified,
              "isnew": res?.isNew,
              "cdt": new Date(),
              "createddate": res?.createdDate,
              "date": res?.createdDate

            }

            try {
              const qrResponse = await getProfileQrCode(
                END_POINTS.phrProfileQrCode,
                response.tokens.token,
              );
              payloadRow.qrcode = `qrCode.jpeg; ${qrResponse}`;
            } catch (error) {
              showToast("error", "Could not load ABHA QR code.");
            }

            try {
              const qrResponse = await getProfileQrCode(
                END_POINTS.phrProfileCard,
                response.tokens.token,
              );
              payloadRow.abhacard = `abhaCard.jpeg; ${qrResponse}`;
            } catch (error) {
              showToast("error", "Could not load ABHA card.");
            }

            const payloadData = {
              token: activeUser?.token,
              page: "PatientABHAProfile",
              data: JSON.stringify(payloadRow),
            };
            const resAbha = await savePage(payloadData).unwrap();
            if (resAbha?.success !== 0 ) {
              showToast(
                "success",
                resAbha?.message
              );
              navigation.goBack();
              return;
            } else {
              throw new Error(
                resAbha?.message || "The ABHA profile could not be saved.",
              );
            }


          } else {
            showToast(
              "error",
              response?.message || "Invalid OTP"
            );
          }
        } else {
          throw new Error("Select an OTP method available for this ABHA address.");
        }
      } catch (error) {
        console.error("ABHA address login failed:", error);
        showToast(
          "error",
          "ABHA address login failed",
          getErrorMessage(error),
        );
      } finally {
        otpVerificationInProgress.current = false;
        setIsVerifyingOtp(false);
        dispatch(hideLoader());
      }
      return;
    }

    try {
      await createSession()
        .unwrap();
      const encryptedValue =
        encryptData(
          otp,
          publicKey,
        );

      const payload =
        getLoginVerifyPayload(
          loginType,
          otpTxnId,
          encryptedValue
        );

      const response =
        await loginVerify(payload).unwrap();

      if (response?.authResult === 'success') {
        const loginToken = response?.token ?? response?.tokens?.token;
        const refreshToken =
          response?.refreshToken ?? response?.tokens?.refreshToken;
        if (!loginToken) {
          throw new Error("ABDM did not return an ABHA login token.");
        }
        showToast(
          "success",
          response?.message || "Verification successful"
        );
        dispatch(setTToken(loginToken));
        setRequiresAccountVerification(!refreshToken);
        if (response?.txnId) {
          dispatch(setTxnId(response.txnId));
          setOtpTxnId(response.txnId);
        }
        // dispatch(setRToken(response?.refreshToken))
        const accounts = normalizeAbhaAccounts(
          response?.accounts ?? response?.users,
        );
        if (!accounts.length) {
          showToast(
            "error",
            "No ABHA accounts were returned for this login.",
          );
          return;
        }
        showAccountSelection(accounts);
        return;

      } else {
        showToast(
          "error",
          response?.message || "Invalid OTP"
        );
      }
    }

    catch (e) {
      showToast(
        "error",
        "Verification Failed",
        getErrorMessage(e),
      );
    } finally {
      otpVerificationInProgress.current = false;
      setIsVerifyingOtp(false);
      dispatch(hideLoader());
      // setTimeout(() => {
      //   navigation.goBack();
      // }, 200)
    }

  };

  const blinkAnim =
    useRef(
      new Animated.Value(1),
    ).current;

  useEffect(() => {
    const showListener = Keyboard.addListener(
      'keyboardDidShow',
      () => {
        console.log('Keyboard Open');
      },
    );

    const hideListener = Keyboard.addListener(
      'keyboardDidHide',
      () => {
        console.log('Keyboard Close');
      },
    );

    return () => {
      showListener.remove();
      hideListener.remove();
    };
  }, []);
  const handleChangeOtp = (
    text: string,
  ) => {
    const numeric =
      text.replace(
        /[^0-9]/g,
        '',
      );

    const value =
      numeric.slice(0, 6);

    setOtp(value);
  };

  useEffect(() => {
    if (otp.length >= 6) {
      return;
    }

    Animated.loop(
      Animated.sequence([
        Animated.timing(
          blinkAnim,
          {
            toValue: 0,
            duration: 500,
            useNativeDriver: true,
          },
        ),
        Animated.timing(
          blinkAnim,
          {
            toValue: 1,
            duration: 500,
            useNativeDriver: true,
          },
        ),
      ]),
    ).start();
  }, [otp.length]);

  const isContinueDisabled = showAbhaAccount
    ? !selectedAccount || isVerifyingSelectedAccount || isLoadingProfileAccount || isContinuingAccount
    : otp.length !== 6 || isLoading || isVerifyingOtp;

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : undefined
        }
      >
        {/* Header */}

        <View style={styles.header}>
          <TouchableOpacity
            onPress={() =>
              navigation.goBack()
            }
            style={styles.backButton}
          >
            <MaterialIcons
              name="arrow-back"
              style={styles.backIcon}
              size={20}
              color="#173D8F"
            />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>
            {
              showAbhaAccount ? 'Profile selection' : 'OTP Verification'
            }

          </Text>

          <View
            style={{ width: 40 }}
          />
        </View>

        {
          showAbhaAccount ? <>
            <AccountList
              accounts={abhaAccounts}
              setSelectedAccount={setSelectedAccount}
              selectedAccount={selectedAccount}
            />

          </> : <View>
            {/* Illustration */}

            {/* Title */}

            <Text style={styles.title}>
              Verify Your Identity
            </Text>

            <Text
              style={styles.subtitle}
            >
              {result?.message || 'Please enter the OTP sent to your registered mobile number.'}
            </Text>

            {/* Hidden Input */}

            <TextInput
              ref={inputRef}
              value={otp}
              onChangeText={
                handleChangeOtp
              }
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
              caretHidden
              placeholderTextColor="#999999"
              contextMenuHidden={
                false
              }
              style={
                styles.hiddenInput
              }
            />

            {/* OTP Boxes */}

            <TouchableOpacity
              activeOpacity={1}
              onPress={() =>
                inputRef.current?.focus()
              }
            >
              <View
                style={
                  styles.otpContainer
                }
              >
                {[0, 1, 2, 3, 4, 5].map(
                  index => {
                    const isActive =
                      otp.length ===
                      index;

                    return (
                      <View
                        key={index}
                        style={[
                          styles.otpBox,
                          isActive && {
                            borderColor:
                              '#1565C0',
                          },
                        ]}
                      >
                        {otp[index] ? (
                          <Text
                            style={
                              styles.otpText
                            }
                          >
                            {
                              otp[
                              index
                              ]
                            }
                          </Text>
                        ) : isActive &&
                          otp.length <
                          6 ? (
                          <Animated.View
                            style={[
                              styles.cursor,
                              {
                                opacity:
                                  blinkAnim,
                              },
                            ]}
                          />
                        ) : null}
                      </View>
                    );
                  },
                )}
              </View>
            </TouchableOpacity>

            {/* Timer */}

            <View
              style={
                styles.timerContainer
              }
            >
              <Text
                style={
                  styles.timerText
                }
              >
                Resend in:{' '}
                {timer}s
              </Text>

              <TouchableOpacity
                disabled={
                  timer > 0 ||
                  resendCount >= 2 ||
                  isVerifyingOtp ||
                  isResendingOtp
                }
                onPress={
                  handleResend
                }
              >
                {isResendingOtp ? (
                  <ActivityIndicator size="small" color="#1565C0" />
                ) : (
                  <Text
                    style={[
                      styles.resendText,
                      (timer > 0 || resendCount >= 2 || isVerifyingOtp) && {
                        opacity: 0.4,
                      }
                    ]}
                  >
                    {resendCount >= 2
                      ? 'Resend limit reached'
                      : 'Resend OTP'}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        }


        {/* Bottom Button */}

        <View
          style={
            styles.bottomBar
          }
        >
          <TouchableOpacity
            disabled={isContinueDisabled}
            onPress={
              () => {
                if (showAbhaAccount) {
                  hanldeAbhaProfile()
                } else {
                  handleVerify()
                }
              }
            }
            style={[
              styles.verifyBtn,
              {
                backgroundColor: ERP_COLOR_CODE.ERP_APP_COLOR
              },
              isContinueDisabled && {
                opacity: 0.5,
              },
            ]}
          >
            {isVerifyingOtp || isContinuingAccount ? (
              <View style={styles.verifyingContent}>
                <ActivityIndicator size="small" color="#FFFFFF" />
                <Text style={styles.verifyText}>
                  {isVerifyingOtp ? 'Verifying OTP...' : 'Loading account...'}
                </Text>
              </View>
            ) : (
              <Text style={styles.verifyText}>
                {showAbhaAccount
                  ? isVerifyingSelectedAccount || isLoadingProfileAccount
                    ? 'Loading...'
                    : 'Continue'
                  : 'Verify OTP'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default OtpVerificationScreen;

const styles =
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor:
        '#F7F8FC',
    },

    cursor: {
      width: 2,
      height: 28,
      backgroundColor:
        '#173D8F',
      borderRadius: 2,
    },
    header: {
      height: 65,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent:
        'space-between',
      paddingHorizontal: 15,
    },

    backButton: {
      width: 40,
      justifyContent:
        'center',
    },

    backIcon: {
      color: '#173D8F',
    },

    headerTitle: {
      fontSize: 22,
      fontWeight: '700',
      color: '#173D8F',
    },

    iconWrap: {
      width: 120,
      height: 120,
      borderRadius: 60,
      backgroundColor:
        '#E9EEFF',
      alignSelf: 'center',
      justifyContent:
        'center',
      alignItems: 'center',
      marginTop: 20,
    },

    lockIcon: {
      fontSize: 50,
    },

    title: {
      fontSize: 28,
      fontWeight: '700',
      color: '#173D8F',
      textAlign: 'center',
      marginTop: 25,
    },

    subtitle: {
      fontSize: 15,
      color: '#666',
      textAlign: 'center',
      marginTop: 10,
    },

    mobile: {
      fontSize: 18,
      fontWeight: '700',
      textAlign: 'center',
      marginTop: 6,
      color: '#222',
    },

    typeChip: {
      alignSelf: 'center',
      marginTop: 18,
      backgroundColor:
        '#173D8F',
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 8,
    },

    typeText: {
      color: '#FFF',
      fontWeight: '600',
    },

    hiddenInput: {
      width: 1,
      height: 1,
    },

    otpContainer: {
      flexDirection: 'row',
      justifyContent:
        'space-between',
      marginTop: 40,
      marginHorizontal: 25,
    },

    otpBox: {
      width: 50,
      height: 60,
      borderRadius: 6,
      backgroundColor:
        '#FFF',
      borderWidth: 2,
      borderColor: '#173D8F',
      justifyContent:
        'center',
      alignItems: 'center',
    },

    otpText: {
      fontSize: 24,
      fontWeight: '700',
      color: '#222',
    },

    timerContainer: {
      marginTop: 30,
      paddingHorizontal: 25,
      flexDirection: 'row',
      justifyContent:
        'space-between',
      alignItems: 'center',
    },

    timerText: {
      fontSize: 15,
      color: '#666',
    },

    resendText: {
      fontSize: 15,
      fontWeight: '700',
      color: '#1565C0',
    },

    bottomBar: {
      bottom: 0,
      left: 0,
      right: 0,
      padding: 20,
      top: 10,
      borderTopWidth: 1,
      borderTopColor:
        '#ECECEC',
    },

    verifyBtn: {
      height: 48,
      borderRadius: 8,
      backgroundColor:
        '#d67031',
      justifyContent:
        'center',
      alignItems: 'center',
    },

    verifyText: {
      color: '#FFF',
      fontSize: 18,
      fontWeight: '700',
    },
    verifyingContent: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
  });