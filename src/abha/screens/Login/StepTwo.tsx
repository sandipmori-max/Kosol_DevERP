import { StyleSheet, Text, TextInput, View } from 'react-native'
import React, { useState } from 'react'
import { styles } from './style';
import OtpInput from '../../Components/OtpInput';
import { encryptData } from '../../utils/encrypt';
import { getEnrollmentPayload, useEnrollmentRequestOtpMutation } from '../../redux/api/enrollmentApi';
import { useDispatch } from 'react-redux';
import { hideLoader, showLoader } from '../../redux/slices/loaderSlice';
import MaterialIcons from '@react-native-vector-icons/material-icons';
import { showToast } from '../../utils/toast';
import { getErrorMessage } from '../../utils/helpers';

const StepTwo = ({
  setStepTwo,
  stepTwo,
  loginType,
  loginValue,
  publicKey,
  txnId,
  onTxnIdChange,
  onResendStateChange,
}: any) => {

  const dispatch = useDispatch()
  const [isResendingOtp, setIsResendingOtp] = useState(false);

  const [enrollmentRequestOtp,] = useEnrollmentRequestOtpMutation();

  return (
    <>

      <OtpInput
        setOpt={(e) => {
          setStepTwo({
            ...stepTwo,
            stepTwoOTP: e,
          });
        }}
        title='Confirm OTP'
        subTitle={stepTwo.stepTwoTitle}
        isDisabled={isResendingOtp}
        handleOTPReSendCalled={async () => {
          setIsResendingOtp(true);
          onResendStateChange(true);
          setStepTwo((previous: typeof stepTwo) => ({
            ...previous,
            stepTwoOTP: "",
          }));
          try {
            dispatch(showLoader());
            const encryptedValue =
              encryptData(
                loginValue,
                publicKey,
              );
            const payloadPassed = getEnrollmentPayload(
              loginType,
              encryptedValue,
              txnId,
            );

            const result = await enrollmentRequestOtp(payloadPassed).unwrap();
            if (!result?.txnId) {
              throw new Error("ABDM did not return an OTP transaction ID.");
            }
            onTxnIdChange(result.txnId);
            setStepTwo((previous: typeof stepTwo) => ({
              ...previous,
              stepTwoTitle: result.message || previous.stepTwoTitle,
            }));
          } catch (error) {
            showToast("error", "Could not resend OTP", getErrorMessage(error));
          } finally {
            setIsResendingOtp(false);
            onResendStateChange(false);
            dispatch(hideLoader());
          }
        }}
      />

      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          Enter Details <Text style={{ color: 'red' }}>*</Text>
        </Text>
        <View style={styles.inputContainer}>
          <Text style={styles.prefix}>+91</Text>
          <TextInput
            value={stepTwo.stepTwoMobileNumber}
            onChangeText={text => {
              let value = text.replace(/\D/g, '').slice(0, 10);;
              setStepTwo({
                ...stepTwo,
                stepTwoMobileNumber: value,
              });
            }}
            placeholder={'Enter Mobile Number'}
            maxLength={10}
            placeholderTextColor="#999999"
            keyboardType={
              [
                'Mobile Number',
                'Register with Mobile Number',
                'Aadhaar Number',
                'ABHA Number',
                'Create ABHA Number',
              ].includes(loginType)
                ? 'number-pad'
                : 'default'
            }
            style={styles.input}
          />

        </View>
        <View style={{
          marginVertical: 4,
          flexDirection: 'row'

        }}>
          <MaterialIcons name='info-outline' color={'#869bea'} style={{ marginRight: 4 }} />
          <Text style={{
            color: '#869bea'
          }}>This mobile number will be used for all the communications related to ABHA.</Text>
        </View>
      </View>
    </>
  )
}

export default StepTwo
