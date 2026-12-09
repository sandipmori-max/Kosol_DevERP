
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Text,
  TouchableOpacity,
  View,
  ScrollView,
  Platform,
  Modal,
  TextInput,
  Pressable,
  Keyboard,
  BackHandler,
} from "react-native";

import { useAppDispatch } from "../../../../store/hooks";
import { styles } from "../page_style";
import { ERP_COLOR_CODE } from "../../../../utils/constants";
import { getDDLThunk } from "../../../../store/slices/dropdown/thunk";
import MaterialIcons from "@react-native-vector-icons/material-icons";
import FullViewLoader from "../../../../components/loader/FullViewLoader";
import useTranslations from "../../../../hooks/useTranslations";
import InputError from "../../../../components/error/InputError";
import NoData from "../../../../components/no_data/NoData";

const CustomMultiPicker = ({
  isValidate,
  label,
  selectedValue,
  onValueChange,
  item,
  errors,
  dtext,
  isFromChild = false,
}: any) => {
  const dispatch = useAppDispatch();
  const { t } = useTranslations();

  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<any[]>([]);
  const [loader, setLoader] = useState(false);
  const [search, setSearch] = useState("");

  // Final selected values
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);

  // Temporary selections inside modal
  const [tempSelectedOptions, setTempSelectedOptions] = useState<string[]>([]);

  // API cache
  const optionsCache = useRef<{ [key: string]: any[] }>({});

  // Initialize selected options
  useEffect(() => {
    const value = dtext || selectedValue || "";

    if (value) {
      setSelectedOptions(
        value
          .split(",")
          .map((s: string) => s.trim())
          .filter(Boolean)
      );
    } else {
      setSelectedOptions([]);
    }
  }, [dtext, selectedValue]);

  // Filter options
  const filteredOptions = useMemo(() => {
    if (!search.trim()) return options;

    return options.filter((opt: any) =>
      opt?.name?.toLowerCase().includes(search.toLowerCase().trim())
    );
  }, [options, search]);

  // Open modal and fetch options
  const handleOpen = useCallback(async () => {
    if (item?.disabled === "1") return;

    setTempSelectedOptions([...selectedOptions]);
    setSearch("");
    setOpen(true);

    if (item?.dtlid && optionsCache.current[item.dtlid]) {
      setOptions(optionsCache.current[item.dtlid]);
      return;
    }

    setLoader(true);

    try {
      const res = await dispatch(
        getDDLThunk({
          dtlid: item?.dtlid,
          where: item?.ddlwhere,
        })
      ).unwrap();

      const data = res?.data ?? [];

      setOptions(data);

      if (item?.dtlid) {
        optionsCache.current[item.dtlid] = data;
      }
    } catch (error) {
      setOptions([]);
    } finally {
      setLoader(false);
    }
  }, [dispatch, item?.dtlid, item?.ddlwhere, item?.disabled, selectedOptions]);

  // Close modal
  const handleClose = useCallback(() => {
    Keyboard.dismiss();
    setOpen(false);
    setSearch("");
  }, []);

  // Android back button
  useEffect(() => {
    if (!open) return;

    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        handleClose();
        return true;
      }
    );

    return () => subscription.remove();
  }, [open, handleClose]);

  // Toggle selection
  const toggleOption = (name: string) => {
    setTempSelectedOptions((prev) =>
      prev.includes(name)
        ? prev.filter((value) => value !== name)
        : [...prev, name]
    );
  };

  // Select all filtered options
  const handleSelectAll = () => {
    const filteredNames = filteredOptions.map((opt: any) => opt?.name);

    const allSelected = filteredNames.every((name: string) =>
      tempSelectedOptions.includes(name)
    );

    if (allSelected) {
      setTempSelectedOptions((prev) =>
        prev.filter((name) => !filteredNames.includes(name))
      );
    } else {
      setTempSelectedOptions((prev) =>
        Array.from(new Set([...prev, ...filteredNames]))
      );
    }
  };

  // Clear all selections
  const handleClearAll = () => {
    setTempSelectedOptions([]);
  };

  // Save selection
  const handleDone = () => {
    setSelectedOptions(tempSelectedOptions);

    // Existing parent API compatibility
    onValueChange(tempSelectedOptions.join(","));

    handleClose();
  };

  const allFilteredSelected =
    filteredOptions.length > 0 &&
    filteredOptions.every((opt: any) =>
      tempSelectedOptions.includes(opt?.name)
    );

  return (
    <View style={{ marginBottom: Platform.OS === "android" ? 6 : 8 }}>

      {/* Label */}
      <View style={{ flexDirection: "row", marginBottom: 6 }}>
        <Text style={styles.label}>{label}</Text>

        {item?.tooltip !== label && (
          <Text> - ( {item?.tooltip} ) </Text>
        )}

        {item?.mandatory === "1" && (
          <Text style={{ color: ERP_COLOR_CODE.ERP_ERROR }}>*</Text>
        )}
      </View>

      {/* Picker Field */}
      <TouchableOpacity
        style={[
          styles.pickerBox,
          item?.disabled === "1" && styles.disabledBox,
          errors[item?.field] && {
            borderColor: ERP_COLOR_CODE.ERP_ERROR,
          },
        ]}
        onPress={handleOpen}
        activeOpacity={0.7}
        disabled={item?.disabled === "1"}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={{
              color: selectedOptions.length
                ? ERP_COLOR_CODE.ERP_BLACK
                : ERP_COLOR_CODE.ERP_888,
              flex: 1,
            }}
            numberOfLines={2}
          >
            {selectedOptions.length
              ? selectedOptions.join(", ")
              : `${t("text.text34")} ${label}`}
          </Text>

          {selectedOptions.length > 0 && (
            <Text
              style={{
                fontSize: 11,
                color: ERP_COLOR_CODE.ERP_888,
                marginTop: 3,
              }}
            >
              {selectedOptions.length} items selected
            </Text>
          )}
        </View>

        <MaterialIcons
          name="keyboard-arrow-down"
          size={24}
          color={ERP_COLOR_CODE.ERP_555}
        />
      </TouchableOpacity>

      {/* Bottom Sheet Modal */}
      <Modal
        visible={open}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={handleClose}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "flex-end",
            backgroundColor: "rgba(0,0,0,0.45)",
          }}
        >

          {/* Backdrop */}
          <Pressable
            style={{
              flex: 1,
            }}
            onPress={handleClose}
          />

          {/* Bottom Sheet */}
          <View
            style={{
              backgroundColor: ERP_COLOR_CODE.ERP_WHITE,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              height: "85%",
              paddingBottom: Platform.OS === "ios" ? 25 : 12,
              overflow: "hidden",
            }}
          >

            {/* Header */}
            <View
              style={{
                alignItems: "center",
                paddingTop: 10,
                paddingBottom: 14,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 5,
                  borderRadius: 10,
                  backgroundColor: "#D0D0D0",
                }}
              />
            </View>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 18,
                paddingBottom: 16,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: "700",
                    color: ERP_COLOR_CODE.ERP_BLACK,
                  }}
                >
                  Select {label}
                </Text>

                <Text
                  style={{
                    fontSize: 12,
                    color: ERP_COLOR_CODE.ERP_888,
                    marginTop: 4,
                  }}
                >
                  Choose one or more options
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleClose}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 20,
                  backgroundColor: "#F2F2F2",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <MaterialIcons
                  name="close"
                  size={21}
                  color={ERP_COLOR_CODE.ERP_BLACK}
                />
              </TouchableOpacity>
            </View>

            {/* Selected Count */}
            <View
              style={{
                marginHorizontal: 16,
                marginBottom: 14,
                padding: 12,
                borderRadius: 10,
                backgroundColor: "#F3F6FF",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <MaterialIcons
                  name="check-circle"
                  size={18}
                  color={ERP_COLOR_CODE.ERP_APP_COLOR}
                />

                <Text
                  style={{
                    marginLeft: 7,
                    color: ERP_COLOR_CODE.ERP_BLACK,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  {tempSelectedOptions.length} Selected
                </Text>
              </View>

              <TouchableOpacity onPress={handleClearAll}>
                <Text
                  style={{
                    color: ERP_COLOR_CODE.ERP_APP_COLOR,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  Clear All
                </Text>
              </TouchableOpacity>
            </View>

            {/* Search */}
            <View
              style={{
                marginHorizontal: 16,
                marginBottom: 14,
                height: 46,
                borderRadius: 10,
                borderWidth: 1,
                borderColor: "#E2E2E2",
                flexDirection: "row",
                alignItems: "center",
                paddingHorizontal: 12,
              }}
            >
              <MaterialIcons
                name="search"
                size={22}
                color={ERP_COLOR_CODE.ERP_888}
              />

              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search options..."
                placeholderTextColor={ERP_COLOR_CODE.ERP_888}
                style={{
                  flex: 1,
                  marginLeft: 8,
                  paddingVertical: 0,
                  color: ERP_COLOR_CODE.ERP_BLACK,
                  fontSize: 14,
                }}
              />

              {search.length > 0 && (
                <TouchableOpacity onPress={() => setSearch("")}>
                  <MaterialIcons
                    name="cancel"
                    size={20}
                    color={ERP_COLOR_CODE.ERP_888}
                  />
                </TouchableOpacity>
              )}
            </View>

            {/* List Header */}
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                paddingHorizontal: 18,
                marginBottom: 10,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: ERP_COLOR_CODE.ERP_555,
                }}
              >
                AVAILABLE OPTIONS ({filteredOptions.length})
              </Text>

              <TouchableOpacity onPress={handleSelectAll}>
                <Text
                  style={{
                    color: ERP_COLOR_CODE.ERP_APP_COLOR,
                    fontSize: 12,
                    fontWeight: "600",
                  }}
                >
                  {allFilteredSelected ? "Deselect All" : "Select All"}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Options List */}
            <View style={{ flex: 1 }}>
              {loader ? (
                <FullViewLoader isShowTop={false} />
              ) : filteredOptions.length > 0 ? (
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{
                    paddingHorizontal: 16,
                    paddingBottom: 15,
                  }}
                >
                  {filteredOptions.map((opt: any, index: number) => {
                    const isSelected = tempSelectedOptions.includes(
                      opt?.name
                    );

                    return (
                      <TouchableOpacity
                        key={`${opt?.value ?? opt?.name}-${index}`}
                        activeOpacity={0.7}
                        onPress={() => toggleOption(opt?.name)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          paddingVertical: 14,
                          paddingHorizontal: 14,
                          marginBottom: 9,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: isSelected
                            ? ERP_COLOR_CODE.ERP_APP_COLOR
                            : "#E8E8E8",
                          backgroundColor: isSelected
                            ? "#F0F4FF"
                            : ERP_COLOR_CODE.ERP_WHITE,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: isSelected ? "700" : "500",
                              color: ERP_COLOR_CODE.ERP_BLACK,
                            }}
                          >
                            {opt?.name}
                          </Text>
                        </View>

                        <MaterialIcons
                          name={
                            isSelected
                              ? "check-circle"
                              : "radio-button-unchecked"
                          }
                          size={23}
                          color={
                            isSelected
                              ? ERP_COLOR_CODE.ERP_APP_COLOR
                              : "#A0A0A0"
                          }
                        />
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : (
                <View
                  style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <NoData isShowTop={false} />
                  {search.length > 0 && (
                    <Text
                      style={{
                        marginTop: 8,
                        color: ERP_COLOR_CODE.ERP_888,
                        fontSize: 12,
                      }}
                    >
                      No matching options found
                    </Text>
                  )}
                </View>
              )}
            </View>

            {/* Footer Buttons */}
            <View
              style={{
                flexDirection: "row",
                paddingHorizontal: 16,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: "#EEEEEE",
                gap: 10,
              }}
            >
              <TouchableOpacity
                onPress={handleClose}
                style={{
                  flex: 1,
                  height: 46,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: "#DDDDDD",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    color: ERP_COLOR_CODE.ERP_BLACK,
                    fontSize: 14,
                    fontWeight: "600",
                  }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleDone}
                style={{
                  flex: 1,
                  height: 46,
                  borderRadius: 10,
                  backgroundColor: ERP_COLOR_CODE.ERP_APP_COLOR,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    color: ERP_COLOR_CODE.ERP_WHITE,
                    fontSize: 14,
                    fontWeight: "700",
                  }}
                >
                  Done ({tempSelectedOptions.length})
                </Text>
              </TouchableOpacity>
            </View>

          </View>
        </View>
      </Modal>

      {/* Validation */}
      {errors[item?.field] && (
        <InputError error={errors[item?.field]} />
      )}
    </View>
  );
};

export default memo(CustomMultiPicker);
