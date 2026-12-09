import { useMemo, useRef, useState } from "react";
import { Keyboard } from "react-native";
import { useDispatch, useSelector } from "react-redux";

import { encryptData } from "../../utils/encrypt";
import {
    formatLoginInput,
    generateCaptcha,
    getPayloadForProfile,
    isStrictIndianMobile,
    stepOneValidator,
    stepTwoValidator,
    TERMS_ONE,
    TERMS_TWO,
    TERMS_FOUR,
    TERMS_FIVE,
    BASE_URL_API,
    generateGUID,
    getErrorMessage,
} from "../../utils/helpers";

import { LOGIN_TYPES, VALIDATION_METHODS } from "../../utils/constants";
import { isValidAadhaar } from "../../utils/aadhaarValidator";

import { showToast } from "../../utils/toast";
import {
    logAbhaApiRequest,
    logAbhaApiResponse,
} from "../../utils/apiLogging";

import { showLoader, hideLoader } from "../../redux/slices/loaderSlice";

import {
    useRequestOtpMutation,
    getPayload,
} from "../../redux/api/loginApi";

import {
    useEnrollmentRequestOtpMutation,
    getEnrollmentPayload,
} from "../../redux/api/enrollmentApi";

import {
    useEnrolByAadhaarMutation,
    getEnrolByAadhaarPayload,
} from "../../redux/api/enrolByAadhaarApi";

import {
    useAuthByAbdmMutation,
    getAuthByAbdmPayload,
} from "../../redux/api/authByAbdmApi";

import {
    useRequestEmailVerificationLinkMutation,
    getEmailVerificationLinkPayload,
} from "../../redux/api/emailVerificationLinkApi";

import {
    useEnrolSuggestionMutation,
} from "../../redux/api/enrolSuggestionApi";

import {
    useEnrolAbhaAddressMutation,
    getEnrolAbhaAddressPayload,
} from "../../redux/api/enrolAbhaAddressApi";

import {
    useLazyProfileAccountQuery,
} from "../../redux/api/profileAccountApi";

import {
    useDlEnrollmentRequestOtpMutation,
    getDlEnrollmentRequestOtpPayload,
} from "../../redux/api/dlEnrollmentRequestOtpApi";

import {
    useSavePageMutation,
} from "../../redux/api/savePageApi";

import { useNavigation } from '@react-navigation/native';
import { setRToken, setTToken, setTxnId } from "../../redux/slices/abhaSlice";
import { useCreateSessionMutation } from "../../redux/api/sessionApi";
import { END_POINTS } from "../../redux/api/end_points";

interface UseLoginFlowProps {
    loginType: string;
    isFromRegister?: boolean;
    isFromCreate?: boolean;
    isFromMobileRegister?: boolean;
    isFromForgotAbhaNumber?: boolean;
    isFromForgotAbhaNumberWithType?: boolean;
}

export const useLoginFlow = ({
    loginType,
    isFromRegister = false,
    isFromCreate = false,
    isFromMobileRegister = false,
    isFromForgotAbhaNumber = false,
    isFromForgotAbhaNumberWithType = false,
}: UseLoginFlowProps) => {

    const dispatch = useDispatch();
    const navigation = useNavigation()

    const publicKey = useSelector(
        (state: any) => state.abhaauth.publicKey
    );

    
      const token = useSelector(
        (state: any) => state.abhaauth.accessToken
      );

    const activeUser = useSelector(
        (state: any) => state.auth.user
    );
    const {
        txnId,
    } = useSelector((state: any) => state.abha);
    const [enrollmentTxnId, setEnrollmentTxnId] = useState("");
    const enrollmentVerificationInProgress = useRef(false);
    const enrollmentOtpResendInProgress = useRef(false);
    const [isEnrollmentOtpResending, setIsEnrollmentOtpResending] = useState(false);
    const stepSubmissionInProgress = useRef(false);
    const updateEnrollmentTxnId = (nextTxnId: string) => {
        setEnrollmentTxnId(nextTxnId);
        dispatch(setTxnId(nextTxnId));
    };
    const updateEnrollmentOtpResending = (isResending: boolean) => {
        enrollmentOtpResendInProgress.current = isResending;
        setIsEnrollmentOtpResending(isResending);
    };

    const stepTwoRef = useRef<any>(null);

    const [
        createSession
    ] = useCreateSessionMutation();

    const [requestOtp] =
        useRequestOtpMutation();

    const [enrollmentRequestOtp] =
        useEnrollmentRequestOtpMutation();

    const [enrolByAadhaar] =
        useEnrolByAadhaarMutation();

    const [authByAbdm] =
        useAuthByAbdmMutation();

    const [requestEmailVerificationLink] =
        useRequestEmailVerificationLinkMutation();

    const [enrolSuggestion] =
        useEnrolSuggestionMutation();

    const [enrolAbhaAddress] =
        useEnrolAbhaAddressMutation();

    const [getProfileAccount] =
        useLazyProfileAccountQuery();

    const [dlEnrollmentRequestOtp] =
        useDlEnrollmentRequestOtpMutation();

    const [savePage] =
        useSavePageMutation();

    const [stepOne, setStepOne] = useState({
        aadhaarNumber: "",
        termsAgree: false,
        authType: "",
        captchaValid: false,
        passedForVarification: false,
        setOneDone: false,
    });

    const [stepTwo, setStepTwo] = useState({
        stepTwoTitle: "",
        stepTwoOTP: "",
        stepTwoMobileNumber: "",
        setTwoDone: false,
    });

    const [stepThree, setStepThree] = useState({
        stepThreeMobile: "",
        stepThreeMobileVerifyed: false,
        stepThreeMobileOTP: "",
        stepThreeMobileAuthDone: false,
        stepThreeEmail: "",
        stepThreeEmailOTP: "",
        stepThreeEmailVarifying: false,
        stepThreeEmailOPTVerify: false,
        stepThreeEmailVarifyDone: false,
    });

    const [stepFour, setStepFour] = useState({
        userName: "",
    });

    const [stepOneDL, setStepOneDL] =
        useState({
            stepOneDLTitle: "",
            stepOneDLOTP: "",
            stepOneDLMobileNumber: "",
            stepOneDLMobileVerifying: false,
            stepOneDLDone: false,
        });

    const [currentStep, setCurrentStep] =
        useState(1);

    const [currentStepDL, setCurrentStepDL] =
        useState(1);

    const [captcha, setCaptcha] =
        useState(generateCaptcha());

    const [captchaValue, setCaptchaValue] =
        useState("");

    const [loginValue, setLoginValue] =
        useState("");

    const [password, setPassword] =
        useState("");

    const [showPassword, setShowPassword] =
        useState(false);

    const [validationMethod, setValidationMethod] =
        useState("");

    const [otpMethod, setOtpMethod] =
        useState("");

    const [isAgreed, setIsAgreed] =
        useState(false);

    const [selectedItem, setSelectedItem] =
        useState<string | null>(null);

    const [abhaSuggestionList, setAbhaSuggestionList] =
        useState<any[]>([]);

    const [abhaResult, setAbhaResult] =
        useState<any>();

    const [showValidationSheet, setShowValidationSheet] =
        useState(false);

    const [validationErrors, setValidationErrors] =
        useState<string[]>([]);

    // ===========================
    // Helpers
    // ===========================

    const refreshCaptcha = () => {
        setCaptcha(generateCaptcha());
        setCaptchaValue("");
    };

    const validationConfig = useMemo(
        () => ({
            [LOGIN_TYPES.AADHAAR]: [
                VALIDATION_METHODS.AADHAAR_OTP,
                VALIDATION_METHODS.FACE_AUTH,
            ],

            [LOGIN_TYPES.ABHA_NUMBER]: [
                VALIDATION_METHODS.AADHAAR_OTP,
                VALIDATION_METHODS.MOBILE_OTP,
                ...(isFromRegister
                    ? []
                    : [VALIDATION_METHODS.FACE_AUTH]),
            ],

            [LOGIN_TYPES.ABHA_ADDRESS]: [
                VALIDATION_METHODS.PASSWORD,
                VALIDATION_METHODS.OTP,
                VALIDATION_METHODS.FACE_AUTH,
            ],

            [LOGIN_TYPES.FORGOT_ABHA_NUMBER]: [
                VALIDATION_METHODS.AADHAAR,
                VALIDATION_METHODS.MOBILE,
            ],
        }),
        [isFromRegister]
    );

    const getProfileQrCode = async (endpoints: any, xtoken: any) => {
        try {
          const requestUrl = `${BASE_URL_API}${endpoints}`;
          logAbhaApiRequest("GET", requestUrl);
          const response = await fetch(
            requestUrl,
            {
              method: "GET",
              headers: {
                Authorization: `Bearer ${token}`,
                "X-token": `Bearer ${xtoken}`,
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

    const shouldShowTerms = useMemo(() => {
        return (
            isFromForgotAbhaNumber ||
            isFromForgotAbhaNumberWithType ||
            loginType === LOGIN_TYPES.AADHAAR ||
            loginType === LOGIN_TYPES.CREATE_ABHA
        );
    }, [
        loginType,
        isFromForgotAbhaNumber,
        isFromForgotAbhaNumberWithType,
    ]);

    const termsText = useMemo(() => {
        if (isFromForgotAbhaNumber) {
            return validationMethod ===
                VALIDATION_METHODS.AADHAAR
                ? TERMS_FOUR
                : TERMS_FIVE;
        }

        switch (loginType) {
            case LOGIN_TYPES.AADHAAR:
                return TERMS_TWO;

            case LOGIN_TYPES.CREATE_ABHA:
                return TERMS_ONE;

            default:
                return "";
        }
    }, [
        loginType,
        validationMethod,
        isFromForgotAbhaNumber,
    ]);

    const handleSelect = (item: string) => {
        setSelectedItem((prev) =>
            prev === item ? null : `${item}`
        );

        setStepFour((prev) => ({
            ...prev,
            userName: item,
        }));
    };
    // ===========================
    // OTP Verify (DL Flow)
    // ===========================

    const handleOTPVerify = async () => {
        if (
            stepOneDL.stepOneDLOTP === "" ||
            stepOneDL.stepOneDLOTP.length < 6
        ) {
            showToast("error", "Please enter OTP.");
            return;
        }

        await createSession()
            .unwrap();
        const encryptedOtp = encryptData(
            stepOneDL.stepOneDLOTP,
            publicKey
        );

        const payload = getAuthByAbdmPayload(
            txnId,
            encryptedOtp
        );

        const result = await authByAbdm(payload).unwrap();

        if (result?.authResult === "success") {
            setStepOneDL((prev) => ({
                ...prev,
                stepOneDLMobileVerifying: false,
            }));

            setCurrentStepDL(2);
        }
    };

    // ===========================
    // Save Profile
    // ===========================

    const handleProfile = async (
        responseProfile: any,
        xtoken?: string,
        enrollmentData = abhaResult,
        profileTxnId = enrollmentData?.txnId || enrollmentTxnId || txnId,
    ) => {
        const profileData = responseProfile?.data ?? responseProfile;
        if (!profileData?.ABHANumber && !profileData?.abhaNumber) {
            throw new Error("ABHA profile details were not returned.");
        }
        if (!xtoken) {
            throw new Error("ABHA profile token is missing.");
        }

        await createSession()
            .unwrap();
        const payloadRow: Record<string, unknown> = getPayloadForProfile(
            stepOne,
            stepTwo,
            stepThree,
            stepFour,
            profileData,
            enrollmentData,
            profileTxnId
        );

        try {
             const qrResponse = await getProfileQrCode(END_POINTS.profileQrCode, xtoken);
             payloadRow.qrcode = `qrCode.jpeg; ${qrResponse}`;
           } catch {
             showToast("error", "Could not load ABHA QR code.");
           }
       
           try {
             const qrResponse = await getProfileQrCode(END_POINTS.profileAbhaCard, xtoken);
             payloadRow.abhacard = `abhaCard.jpeg; ${qrResponse}`;
           } catch {
             showToast("error", "Could not load ABHA card.");
           }
        const payloadData = {
            token: activeUser?.token,
            page: "PatientABHAProfile",
            data: JSON.stringify(payloadRow),
        };

        const res = await savePage(payloadData).unwrap();
        if (Number(res?.success) === 1) {
            showToast(
                "success",
                res?.message
            );
            navigation.goBack();
            return;
        }
        throw new Error(res?.message || "The ABHA profile could not be saved.");
    };
    // ===========================
    // Step 1
    // ===========================

    const handleStepOne = async () => {

        const errors = stepOneValidator(
            stepOne,
            captchaValue,
            captcha
        );

        if (errors.length > 0) {
            setValidationErrors(errors);
            setShowValidationSheet(true)
            return;
        }

        setValidationErrors([]);

        if (stepOne.aadhaarNumber && stepOne.aadhaarNumber.length === 12 && !isValidAadhaar(stepOne.aadhaarNumber)) {
            showToast(
                "error",
                "Please enter a valid Aadhaar number."
            );
            return;
        }
        setStepOne((prev) => ({
            ...prev,
            passedForVarification: true,
        }));

        if (!publicKey) {
            showToast(
                "error",
                "Public key not found. Please try again later."
            );
            return;
        }

        await createSession()
            .unwrap();
        const encryptedValue = encryptData(
            stepOne?.aadhaarNumber,
            publicKey
        );

        const payload = getEnrollmentPayload(
            loginType,
            encryptedValue,
            ""
        );

        const result =
            await enrollmentRequestOtp(payload).unwrap();
        if (!result?.txnId) {
            throw new Error("ABDM did not return an OTP transaction ID.");
        }
        updateEnrollmentTxnId(result.txnId);

        setStepTwo((prev) => ({
            ...prev,
            stepTwoTitle: result?.message,
        }));

        setCurrentStep(2);
    };

    // ===========================
    // Step 2
    // ===========================

    const handleStepTwo = async () => {
        if (enrollmentOtpResendInProgress.current) {
            showToast("info", "Please wait for the resent OTP before verifying.");
            return;
        }
        if (enrollmentVerificationInProgress.current) {
            return;
        }
        enrollmentVerificationInProgress.current = true;
        dispatch(showLoader());

        try {
            const errors = stepTwoValidator(stepTwo);
            if (errors.length > 0) {
                setValidationErrors(errors);
                setShowValidationSheet(true)
                return;
            }

            setValidationErrors([]);

            if (!enrollmentTxnId) {
                throw new Error("OTP transaction is missing. Request a new OTP.");
            }
            if (
                !isStrictIndianMobile(
                    `+91${stepTwo.stepTwoMobileNumber}`
                )
            ) {

                setValidationErrors(['Please enter a valid mobile number.']);
                setShowValidationSheet(true)
                return;
            }
            await createSession()
                .unwrap();
            const encryptedOtp = encryptData(
                stepTwo.stepTwoOTP,
                publicKey
            );

            const payload = getEnrolByAadhaarPayload(
                enrollmentTxnId,
                encryptedOtp,
                stepTwo.stepTwoMobileNumber
            );

            const result =
                await enrolByAadhaar(payload).unwrap();
            const profileToken = result?.tokens?.token ?? result?.token;
            const refreshToken =
                result?.tokens?.refreshToken ?? result?.refreshToken;
            if (!profileToken) {
                throw new Error("ABDM did not return an ABHA profile token.");
            }
            if (!result?.txnId) {
                throw new Error("ABDM did not return an enrollment transaction ID.");
            }
            updateEnrollmentTxnId(result.txnId);
            const enrollmentResult = {
                ...result,
                tokens: {
                    ...result?.tokens,
                    token: profileToken,
                    refreshToken,
                    expiresIn: result?.tokens?.expiresIn ?? result?.expiresIn,
                    refreshExpiresIn:
                        result?.tokens?.refreshExpiresIn ?? result?.refreshExpiresIn,
                },
            };
            setAbhaResult(enrollmentResult);
            dispatch(setTToken(profileToken));
            if (refreshToken) {
                dispatch(setRToken(refreshToken));
            }
            showToast('info', result?.message)
            const isNewAccount = result?.isNew ?? result?.data?.isNew;
            const enrollmentMessage =
                result?.message ?? result?.data?.message;
            const isExistingAccount =
                isNewAccount === false ||
                (typeof isNewAccount === "string" &&
                    isNewAccount.toLowerCase() === "false") ||
                (typeof enrollmentMessage === "string" &&
                    /\balready\s+exists?\b/i.test(enrollmentMessage));

            if (isExistingAccount) {
                const responseProfile =
                    await getProfileAccount().unwrap();
                await handleProfile(responseProfile, profileToken, enrollmentResult);
                return;
            }

            setCurrentStep(3);
        } finally {
            enrollmentVerificationInProgress.current = false;
            dispatch(hideLoader());
        }
    };
    // ===========================
    // Step 3
    // ===========================

    const handleStepThree = async () => {
        if (
            !stepThree.stepThreeMobileAuthDone &&
            stepThree.stepThreeMobileVerifyed
        ) {
            if (
                !stepThree.stepThreeMobileOTP ||
                stepThree.stepThreeMobileOTP.length < 6
            ) {
                setValidationErrors(['Please enter a valid OTP.']);
                setShowValidationSheet(true)
                return;
            }
            if (!enrollmentTxnId) {
                throw new Error("OTP transaction is missing. Request a new OTP.");
            }
            await createSession()
                .unwrap();
            const encryptedOtp = encryptData(
                stepThree.stepThreeMobileOTP,
                publicKey
            );

            const payload = getAuthByAbdmPayload(
                enrollmentTxnId,
                encryptedOtp
            );

            const result = await authByAbdm(payload).unwrap();

            if (result?.authResult === "success") {
                if (result?.txnId) {
                    updateEnrollmentTxnId(result.txnId);
                }
                setStepThree((prev) => ({
                    ...prev,
                    stepThreeMobileAuthDone: true,
                }));
            } else {
                throw new Error(result?.message || "Mobile OTP verification failed.");
            }

            return;
        }

        if (
            stepThree.stepThreeMobileAuthDone &&
            !stepThree.stepThreeEmailVarifying
        ) {
            setStepThree((prev) => ({
                ...prev,
                stepThreeEmailVarifying: true,
            }));

            return;
        }

        if (
            stepThree.stepThreeMobileAuthDone &&
            stepThree.stepThreeEmailVarifying &&
            !stepThree.stepThreeEmailVarifyDone
        ) {
            if (!enrollmentTxnId) {
                throw new Error("ABHA enrollment transaction is missing. Please restart the flow.");
            }
            await createSession()
                .unwrap();
            const response = await enrolSuggestion({
                txnId: enrollmentTxnId,
            }).unwrap();

            if (response?.txnId) {
                updateEnrollmentTxnId(response.txnId);
            }
            if (!Array.isArray(response?.abhaAddressList) || !response.abhaAddressList.length) {
                throw new Error("ABDM did not return any ABHA address suggestions.");
            }
            setAbhaSuggestionList(response.abhaAddressList);

            setCurrentStep(4);

            return;
        }

        setValidationErrors(['Please verify your mobile number.']);
        setShowValidationSheet(true)
    };

    // ===========================
    // Step 4
    // ===========================

    const handleStepFour = async () => {
        if (!stepFour.userName) {
            setValidationErrors(['ABHA Address selection is required']);
            setShowValidationSheet(true)
            return;
        }
        if (!enrollmentTxnId) {
            throw new Error("ABHA enrollment transaction is missing. Please restart the flow.");
        }
        await createSession()
            .unwrap();
        const addressResult = await enrolAbhaAddress(
            getEnrolAbhaAddressPayload(
                enrollmentTxnId,
                `${stepFour.userName}`,
                1
            )
        ).unwrap();
        if (addressResult?.txnId) {
            updateEnrollmentTxnId(addressResult.txnId);
        }

        const responseProfile =
            await getProfileAccount().unwrap();

        await handleProfile(
            responseProfile,
            abhaResult?.tokens?.token,
            abhaResult,
            addressResult?.txnId ?? enrollmentTxnId,
        );
    };

    // ===========================
    // Step Handlers
    // ===========================

    const STEP_HANDLERS: Record<number, () => Promise<void>> = {
        1: handleStepOne,
        2: handleStepTwo,
        3: handleStepThree,
        4: handleStepFour,
    };

    const handleSteps = async () => {
        if (stepSubmissionInProgress.current) {
            return;
        }
        stepSubmissionInProgress.current = true;
        dispatch(showLoader());

        try {
            await STEP_HANDLERS[currentStep]?.();
        } catch (error) {
            showToast("error", "ABHA creation failed", getErrorMessage(error));
        } finally {
            stepSubmissionInProgress.current = false;
            dispatch(hideLoader());
        }
    };

    return {
        // Step 1
        stepOne,
        setStepOne,

        // Step 2
        stepTwo,
        setStepTwo,

        // Step 3
        stepThree,
        setStepThree,

        // Step 4
        stepFour,
        setStepFour,

        // DL Flow
        stepOneDL,
        setStepOneDL,

        // Current Steps
        currentStep,
        setCurrentStep,

        currentStepDL,
        setCurrentStepDL,

        // Login
        loginValue,
        setLoginValue,

        password,
        setPassword,

        showPassword,
        setShowPassword,

        // Validation
        validationMethod,
        setValidationMethod,

        otpMethod,
        setOtpMethod,

        validationConfig,

        // Terms
        isAgreed,
        setIsAgreed,

        shouldShowTerms,
        termsText,

        // Captcha
        captcha,
        captchaValue,
        setCaptchaValue,
        refreshCaptcha,

        // ABHA
        abhaSuggestionList,
        setAbhaSuggestionList,

        abhaResult,
        setAbhaResult,

        selectedItem,
        setSelectedItem,

        // Bottom Sheet
        showValidationSheet,
        setShowValidationSheet,

        validationErrors,
        setValidationErrors,

        // Ref
        stepTwoRef,

        // APIs (if UI still needs them)
        requestOtp,
        enrollmentRequestOtp,
        enrolByAadhaar,
        authByAbdm,
        requestEmailVerificationLink,
        enrolSuggestion,
        enrolAbhaAddress,
        getProfileAccount,
        dlEnrollmentRequestOtp,
        savePage, 

        // Helpers
        handleSelect,
        handleOTPVerify,

        // Step Handlers
        handleStepOne,
        handleStepTwo,
        handleStepThree,
        handleStepFour,
        handleSteps,

        // Redux values
        publicKey,
        txnId,
        enrollmentTxnId,
        updateEnrollmentTxnId,
        isEnrollmentOtpResending,
        updateEnrollmentOtpResending,
        activeUser,

        // Utils
        dispatch,
        Keyboard,
        formatLoginInput,
        getPayload,
        getEnrollmentPayload,
        getEnrolByAadhaarPayload,
        getAuthByAbdmPayload,
        getEmailVerificationLinkPayload,
        getEnrolAbhaAddressPayload,
        getDlEnrollmentRequestOtpPayload,
    };

};