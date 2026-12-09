import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Keyboard,
  TouchableWithoutFeedback,
  TouchableOpacity,
  Text,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Dimensions,
  ImageBackground,
  useWindowDimensions,
} from "react-native";
import DeviceInfo from "react-native-device-info";

import { useAppDispatch, useAppSelector } from "../../../store/hooks";
import { getERPAppConfigMenuThunk, loginUserThunk } from "../../../store/slices/auth/thunk";
import CustomAlert from "../../../components/alert/CustomAlert";
import useTranslations from "../../../hooks/useTranslations";
import { styles } from "./login_style";
import LoginHeader from "./components/LoginHeader";
import LoginForm from "./components/LoginForm";
import LoginWithPhone from "./components/LoginWithPhone";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ERP_COLOR_CODE } from "../../../utils/constants";
import { setReloadApp } from "../../../store/slices/reloadApp/reloadAppSlice";
import { ERP_GIF } from "../../../assets";
import { updateAppMenuList } from "../../../store/slices/auth/authSlice";
import { requestAndroidPermission, requestNotificationPermission } from "../../../utils/helpers";
import MaterialIcons from "@react-native-vector-icons/material-icons";

const LoginScreen = ({ navigation, route }: any) => {
  const { t } = useTranslations();
  const dispatch = useAppDispatch();
  const { height, width } = useWindowDimensions();
  const isLandscape = width > height;

  const isAddingAccount = route?.params?.isAddingAccount || false;
  const [loginMode, setLoginMode] = useState<"phone" | "password">("phone");
  const { isLoading } = useAppSelector((state) => state.auth);
  const theme = useAppSelector((state) => state?.theme.mode);

  const [deviceId, setDeviceId] = useState<string>("");
  const [alertVisible, setAlertVisible] = useState(false);
  const [alertConfig, setAlertConfig] = useState({
    title: "",
    message: "",
    type: "info" as "error" | "success" | "info",
  });
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const isIpad =
    (Platform.OS === "ios" && Platform.isPad) || DeviceInfo.isTablet() || Platform.isTV;
  useEffect(() => {
    const fetchDeviceName = async () => {
      const name = Platform.OS === 'ios' ? DeviceInfo.getModel() + " " + await DeviceInfo.getUniqueId() : await DeviceInfo.getDeviceName();
      setDeviceId(name);
      AsyncStorage.setItem("device", name);
    };
    fetchDeviceName();

    const keyboardDidShow = Keyboard.addListener("keyboardDidShow", (e) => {
      setKeyboardHeight(e.endCoordinates.height + 10);
    });
    const keyboardDidHide = Keyboard.addListener("keyboardDidHide", () => {
      setKeyboardHeight(0);
    });

    return () => {
      keyboardDidShow.remove();
      keyboardDidHide.remove();
    };
  }, []);


  const setupNotification = async () => {
    try {
      let granted = false;

      if (Platform.OS === "android") {
        granted = await requestAndroidPermission();
      } else {
        granted = await requestNotificationPermission();
      }

      // if (!granted) {
      //   console.log("Permission not granted");
      //   return;
      // }

    } catch (error) {
      console.log(error);
    }
  };

  const handlePersistAfterLogin = async (
    company_code: string,
    password: string,
    user_credentials: { user: string; name?: string },
    response: any,
    companyData: any,
  ) => {
    await setupNotification();
    dispatch(
      loginUserThunk({
        company_code,
        password,
        isAddingAccount,
        user_credentials,
        response,
        companyData,
      }),
    );
    try {
      await dispatch(getERPAppConfigMenuThunk());
    } catch (error) {
      dispatch(updateAppMenuList([])); // Clear menu on error
      console.log("Error fetching app config menu:", error);
    }
    setTimeout(() => {
      dispatch(setReloadApp());
    }, 1000);
  };

  const showAlert = (config: {
    title: string;
    message: string;
    type: "error" | "success" | "info";
  }) => {
    setAlertConfig(config);
    setAlertVisible(true);
  };
  const pressAnim = useRef(new Animated.Value(1)).current;
  const onPressIn = () => {
    Animated.spring(pressAnim, {
      toValue: 0.96,
      useNativeDriver: true,
    }).start();
  };

  const onPressOut = () => {
    Animated.spring(pressAnim, {
      toValue: 1,
      friction: 4,
      tension: 150,
      useNativeDriver: true,
    }).start();
  };

  const renderLoginForm = () => (
    <>
      <LoginForm
          deviceId={deviceId}
          isAddingAccount={isAddingAccount}
          isLoading={isLoading}
          onLoginSuccess={handlePersistAfterLogin}
          showAlert={showAlert}
        />

      {/* <View
        style={{
          flexDirection: 'row',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 16,
          marginBottom: 20,
        }}>
        {(['password', 'phone'] as const).map(mode => {
          const isActive = loginMode === mode;
          const activeColor = ERP_COLOR_CODE.ERP_APP_COLOR;

          return (
            <TouchableOpacity
              key={mode}
              activeOpacity={0.85}
              onPress={() => setLoginMode(mode)}
              style={{
                width: 130,
                height: 110,
                borderRadius: 8,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: isActive ? '#EEF4FF' : '#f5f3f3',
                borderWidth: 1,
                borderColor: isActive ? activeColor : '#E5E7EB',

              }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 4,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: isActive ? activeColor : '#F3F4F6',
                }}>
                <MaterialIcons
                  name={mode === 'phone' ? 'smartphone' : 'lock-outline'}
                  size={25}
                  color={isActive ? '#FFFFFF' : '#6B7280'}
                />
              </View>

              <Text
                style={{
                  marginTop: 9,
                  fontSize: 12,
                  fontWeight: isActive ? '700' : '600',
                  color: isActive ? activeColor : '#6B7280',
                  textAlign: 'center',
                }}>
                {t(
                  mode === 'phone'
                    ? 'auth.phoneLogin'
                    : 'auth.passwordLogin',
                )}
              </Text>

              {isActive && (
                <View
                  style={{
                    position: 'absolute',
                    top: 7,
                    right: 7,
                    width: 17,
                    height: 17,
                    borderRadius: 5,
                    backgroundColor: activeColor,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <MaterialIcons
                    name="check"
                    size={12}
                    color="#FFFFFF"
                  />
                </View>
              )}
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={{
        height: 350
      }}>
        {loginMode === "phone" ? (
          <LoginWithPhone
            deviceId={deviceId}
            isAddingAccount={isAddingAccount}
            isLoading={isLoading}
            onLoginSuccess={handlePersistAfterLogin}
            showAlert={showAlert}
          />
        ) : (
          <LoginForm
            deviceId={deviceId}
            isAddingAccount={isAddingAccount}
            isLoading={isLoading}
            onLoginSuccess={handlePersistAfterLogin}
            showAlert={showAlert}
          />
        )}
      </View> */}
    </>
  );

  return (

    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: ERP_COLOR_CODE.ERP_WHITE }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ImageBackground
          source={theme === "dark" ? "" : ERP_GIF.BACK_IMG}
          style={{
            height: Dimensions.get("screen").height,
            width: Dimensions.get("screen").width,
          }}
          resizeMode="cover"
        >
          <FlatList
            data={[""]}
            bounces={false}

            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              paddingBottom: keyboardHeight / 2 || 20,
            }}
            renderItem={() => (
              <>
                <View
                  style={[
                    styles.formContainer,

                    isIpad && {
                      padding: 80,
                    }
                  ]}
                >
                  {isLandscape ? (
                    <>
                      <View
                        style={{
                          flexDirection: "row",
                          alignContent: "center",
                          alignItems: "center",
                          justifyContent: "center",


                        }}
                      >
                        <View
                          style={{
                            left: -40,
                            width: "40%",
                          }}
                        >
                          <LoginHeader
                            isAddingAccount={isAddingAccount}
                            t={t}
                          />
                        </View>

                        <View
                          style={{
                            width: "35%",
                            left: -20,
                            right: 10,
                          }}
                        >
                          {renderLoginForm()}
                        </View>
                      </View>
                    </>
                  ) : (
                    <View  >
                      <LoginHeader isAddingAccount={isAddingAccount} t={t} />
                      {renderLoginForm()}
                      {isAddingAccount && (
                        <Animated.View
                          style={{
                            transform: [{ scale: pressAnim }],
                          }}
                        >
                          <TouchableOpacity
                            style={styles.cancelButton}
                            onPress={() => navigation.goBack()}
                            activeOpacity={0.8}
                            onPressIn={onPressIn}
                            onPressOut={onPressOut}
                          >
                            <Text style={styles.cancelButtonText}>
                              {t("auth.cancel")}
                            </Text>
                          </TouchableOpacity>
                        </Animated.View>
                      )}
                    </View>
                  )}
                </View>
              </>
            )}
            keyExtractor={(item, index) => index.toString()}
          />
        </ImageBackground>
        <CustomAlert
          visible={alertVisible}
          title={alertConfig.title}
          message={alertConfig.message}
          type={alertConfig.type}
          onClose={() => setAlertVisible(false)}
          actionLoader={undefined}
          closeHide={undefined}
        />
      </KeyboardAvoidingView>
    </TouchableWithoutFeedback>
  );
};

export default LoginScreen;
