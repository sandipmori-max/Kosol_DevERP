
import React, {
  useMemo,
  useState,
  useCallback,
  memo,
} from "react";

import {
  View,
  Text,
  TouchableOpacity,
  Dimensions,
  FlatList,
  ScrollView,
  Image,
  Alert,
  Linking,
} from "react-native";

import MaterialIcons from "@react-native-vector-icons/material-icons";
import { useNavigation } from "@react-navigation/native";

import { formatHeaderTitle } from "../../../../utils/helpers";
import { ERP_COLOR_CODE } from "../../../../utils/constants";
import MemoizedFooterView from "./MemoizedFooterView";
import { useAppSelector } from "../../../../store/hooks";
import NoData from "../../../../components/no_data/NoData";
import useTranslations from "../../../../hooks/useTranslations";

/* ================= CONSTANTS ================= */

const SCREEN_WIDTH = Dimensions.get("window").width;

const COLORS = {
  light: {
    header: "#1E3557",
    group: "#E8F1FB",
    subGroup: "#F0F5FC",
    background: "#FFFFFF",
    alternate: "#F7F9FC",
    border: "#E5EAF0",
    text: "#172B4D",
    secondaryText: "#64748B",
    muted: "#94A3B8",
    actionText: "#FFFFFF",
    empty: "#FFFFFF",
  },

  dark: {
    header: "#17243A",
    group: "#263B57",
    subGroup: "#202F45",
    background: "#111827",
    alternate: "#182335",
    border: "#334155",
    text: "#F1F5F9",
    secondaryText: "#CBD5E1",
    muted: "#94A3B8",
    actionText: "#FFFFFF",
    empty: "#111827",
  },
};

/* ================= MEMOIZED HEADER ================= */

const TableHeader = memo(
  ({
    allKeys,
    columnWidth,
    getHeaderConfig,
    themeColors,
  }: any) => {
    return (
      <View
        style={{
          flexDirection: "row",
          backgroundColor:  ERP_COLOR_CODE.ERP_APP_COLOR,
          borderBottomWidth: 2,
          borderBottomColor: ERP_COLOR_CODE.ERP_APP_COLOR,
        }}
      >
        {allKeys.map((key: string, idx: number) => {
          const config = getHeaderConfig(key);

          const headerTitle =
            config?.headertext ||
            config?.fieldtitle ||
            config?.title ||
            formatHeaderTitle(key);

          const isId = key === "#ID";

          return (
            <View
              key={`${key}-${idx}`}
              style={{
                width: isId ? 48 : columnWidth,
                minWidth: isId ? 48 : 110,
                height: 46,
                paddingHorizontal: 10,
                borderRightWidth: 1,
                borderRightColor: "rgba(255,255,255,0.12)",
                justifyContent: "center",
                alignItems: isId ? "center" : "flex-start",
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  color: "#FFFFFF",
                  fontSize: 11,
                  fontWeight: "800",
                  letterSpacing: 0.4,
                  textTransform: "uppercase",
                }}
              >
                {isId ? "#ID" : headerTitle}
              </Text>
            </View>
          );
        })}
      </View>
    );
  }
);

/* ================= GROUP HEADER ================= */

const GroupHeader = memo(
  ({
    title,
    count,
    isCollapsed,
    onPress,
    themeColors,
  }: any) => {
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={onPress}
        style={{
          minHeight: 40,
          backgroundColor: themeColors.group,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: themeColors.border,
          borderLeftWidth: 3,
          borderLeftColor: ERP_COLOR_CODE.ERP_COLOR,
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flex: 1,
          }}
        >
          <MaterialIcons
            name={
              isCollapsed
                ? "keyboard-arrow-right"
                : "keyboard-arrow-down"
            }
            size={21}
            color={themeColors.text}
          />

          <Text
            numberOfLines={1}
            style={{
              color: themeColors.text,
              fontSize: 13,
              fontWeight: "800",
              flex: 1,
              marginLeft: 5,
            }}
          >
            {title}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: themeColors.background,
            paddingHorizontal: 10,
            paddingVertical: 3,
            borderRadius: 12,
          }}
        >
          <Text
            style={{
              color: themeColors.text,
              fontSize: 11,
              fontWeight: "700",
            }}
          >
            {count}
          </Text>
        </View>
      </TouchableOpacity>
    );
  }
);

/* ================= SUB GROUP HEADER ================= */

const SubGroupHeader = memo(
  ({
    title,
    count,
    isCollapsed,
    onPress,
    themeColors,
  }: any) => {
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={onPress}
        style={{
          minHeight: 37,
          backgroundColor: themeColors.subGroup,
          paddingHorizontal: 20,
          paddingVertical: 7,
          borderBottomWidth: 1,
          borderBottomColor: themeColors.border,
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flex: 1,
          }}
        >
          <MaterialIcons
            name={
              isCollapsed
                ? "chevron-right"
                : "expand-more"
            }
            size={19}
            color={themeColors.secondaryText}
          />

          <Text
            numberOfLines={1}
            style={{
              color: themeColors.text,
              fontSize: 12,
              fontWeight: "700",
              marginLeft: 5,
            }}
          >
            {title}
          </Text>
        </View>

        <Text
          style={{
            color: themeColors.secondaryText,
            fontSize: 11,
            fontWeight: "600",
          }}
        >
          {count} Records
        </Text>
      </TouchableOpacity>
    );
  }
);

/* ================= MAIN COMPONENT ================= */

const TableView = ({
  configData,
  filteredData,
  loadingListId,
  totalAmount,
  pageParamsName,
  pageName,
  handleActionButtonPressed,
  setIsFilterVisible,
  setSearchQuery,
  totalQty,
  isFromBusinessCard,
  parsedConfig,
  primaryGroupKey = "",
  secondaryGroupKey = "",
  downloadingId,
  setDownloadingId,
  downloadModalVisible,
  setDownloadModalVisible,
  downloadProgress,
  setDownloadProgress,
  isDownloading,
  setIsDownloading,
}: any) => {
  const navigation = useNavigation<any>();

  const { t } = useTranslations();

  const theme = useAppSelector(
    (state) => state?.theme?.mode
  );

  const themeColors =
    theme === "dark" ? COLORS.dark : COLORS.light;

  /* ================= STATE ================= */
  const screenWidth = Dimensions.get("window").width;
  const [collapsedGroups, setCollapsedGroups] =
    useState<any>({});

  const [collapsedSubGroups, setCollapsedSubGroups] =
    useState<any>({});

  /* ================= COLUMN WIDTH ================= */

  const columnWidth = Math.max(
    120,
    Math.min(165, SCREEN_WIDTH / 4)
  );

  /* ================= HELPERS ================= */

  const getDynamicLabel = useCallback((key: string) => {
    return key
      .replace(/^btn_/, "")
      .split("_")
      .map(
        (word) =>
          word.charAt(0).toUpperCase() +
          word.slice(1)
      )
      .join(" ");
  }, []);

   const getButtonConfig = (key: string) => {
    const parts = key.split("/");

    const buttonKey = parts[0];
    let icon = "";
    let color = "#2196F3";
    let showIcon = false;
    let showLabel = true;

    if (parts.length >= 2) {
      if (parts[1].startsWith("#")) {
        color = parts[1];
      } else {
        icon = parts[1];
        showIcon = true;
      }
    }

    if (parts.length >= 3) {
      if (parts[2].startsWith("#")) {
        color = parts[2];
      }
    }

    // Default: icon + color means icon only
    if (parts.length === 3 && showIcon) {
      showLabel = false;
    }

    // Explicit true means icon + label
    if (parts[3] === "true") {
      showLabel = true;
    }

    const label = buttonKey
      .replace(/^btn_/, "")
      .split("_")
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(" ");

    return {
      buttonKey,
      icon,
      color,
      label,
      showIcon,
      showLabel,
    };
  };

  const getButtonMeta = useCallback(
    (key: string) => {
      const configItem = configData?.find(
        (cfg: any) =>
          cfg?.datafield?.toLowerCase() ===
          key?.toLowerCase()
      );

      return {
        label: configItem?.headertext || "Action",
        color:
          configItem?.colorcode ||
          ERP_COLOR_CODE.ERP_COLOR,
        icon: configItem?.icon || null,
      };
    },
    [configData]
  );

  const getHeaderConfig = useCallback(
    (key: string) => {
      return configData?.find(
        (cfg: any) =>
          cfg?.datafield?.toLowerCase() ===
          key?.toLowerCase()
      ) || null;
    },
    [configData]
  );

  const formatValue = useCallback((value: any) => {
    if (
      value === null ||
      value === undefined ||
      value === ""
    ) {
      return "-";
    }

    if (typeof value === "object") {
      return JSON.stringify(value);
    }

    return String(value);
  }, []);

  /* ================= ALL KEYS ================= */

  const allKeys = useMemo(() => {
    if (!filteredData?.length) {
      return [];
    }

    return [
      "#ID",
      ...Object.keys(filteredData[0]).filter(
        (key) =>
          key !== "id" &&
          key !== "html" &&
          !key.startsWith("btn_")
      ),
    ];
  }, [filteredData]);

  /* ================= GROUPED DATA ================= */

  const groupedData = useMemo(() => {
    if (!filteredData?.length) {
      return [];
    }

    if (!primaryGroupKey) {
      return [
        {
          title: "Data",
          data: filteredData,
        },
      ];
    }

    const grouped: any = {};

    filteredData.forEach((item: any) => {
      let primaryValue = item?.[primaryGroupKey];

      if (
        primaryValue === null ||
        primaryValue === undefined ||
        primaryValue === ""
      ) {
        primaryValue = "Others";
      }

      primaryValue = String(primaryValue);

      if (!grouped[primaryValue]) {
        grouped[primaryValue] = {
          title: primaryValue,
          data: [],
          children: {},
        };
      }

      if (secondaryGroupKey) {
        let secondaryValue = item?.[secondaryGroupKey];

        if (
          secondaryValue === null ||
          secondaryValue === undefined ||
          secondaryValue === ""
        ) {
          secondaryValue = "Others";
        }

        secondaryValue = String(secondaryValue);

        if (
          !grouped[primaryValue].children[secondaryValue]
        ) {
          grouped[primaryValue].children[secondaryValue] = [];
        }

        grouped[primaryValue].children[
          secondaryValue
        ].push(item);
      } else {
        grouped[primaryValue].data.push(item);
      }
    });

    return Object.values(grouped);
  }, [
    filteredData,
    primaryGroupKey,
    secondaryGroupKey,
  ]);

  /* ================= ROW NUMBER MAP ================= */

  const rowNumberMap = useMemo(() => {
    const map = new Map<any, number>();

    filteredData?.forEach((item: any, index: number) => {
      map.set(item, index + 1);
    });

    return map;
  }, [filteredData]);

  /* ================= TOGGLE GROUP ================= */

  const toggleGroup = useCallback((title: string) => {
    setCollapsedGroups((prev: any) => ({
      ...prev,
      [title]: !prev?.[title],
    }));
  }, []);

  const toggleSubGroup = useCallback(
    (parent: string, title: string) => {
      const key = `${parent}_${title}`;

      setCollapsedSubGroups((prev: any) => ({
        ...prev,
        [key]: !prev?.[key],
      }));
    },
    []
  );

  /* ================= ACTION BUTTON ================= */

  const handleButtonPress = useCallback(
    async (
      key: string,
      actionValue: any,
      label: string,
      color: string,
      item: any,
      authUser: any
    ) => {
      if (authUser) return;

      if (key === "btn_map") {
        const mapUrl = actionValue;

        if (
          !mapUrl ||
          typeof mapUrl !== "string" ||
          !mapUrl.trim()
        ) {
          Alert.alert(
            "Map Error",
            "Map URL is empty or invalid."
          );
          return;
        }

        Linking.openURL(mapUrl).catch((error) => {
          console.log("Map URL open error:", error);
          Alert.alert("Map Error", "Unable to open map.");
        });

        return;
      }

      if (key === "btn_download") {
        if (isDownloading) return;

        if (
          !actionValue ||
          typeof actionValue !== "string" ||
          !actionValue.trim()
        ) {
          Alert.alert(
            "Download Error",
            "Download URL is empty or invalid."
          );
          return;
        }

        try {
          setIsDownloading(true);
          await Linking.openURL(actionValue);
        } catch (error: any) {
          setDownloadModalVisible?.(false);

          Alert.alert(
            "Download Error",
            error?.message || "Download failed."
          );
        } finally {
          setIsDownloading(false);
        }

        return;
      }

      handleActionButtonPressed(
        actionValue,
        label,
        color,
        item?.id,
        item
      );
    },
    [
      isDownloading,
      setIsDownloading,
      setDownloadModalVisible,
      handleActionButtonPressed,
    ]
  );

  /* ================= RENDER ROW ================= */

  const renderItem = useCallback(
    ({
      item,
      index,
    }: {
      item: any;
      index: number;
    }) => {
      const btnKeys = Object.keys(item).filter(
        (key) => key.startsWith("btn_")
      );

      const authUser = item?.authuser;

      const rowNumber = rowNumberMap.get(item) ?? index + 1;

      const editEnabled =
        parsedConfig?.editentry === 1 ||
        parsedConfig?.editentry === "1";

      return (
        <TouchableOpacity
          activeOpacity={0.96}
          onPress={() => {
            if (!parsedConfig || authUser) return;

            if (editEnabled) {
              setSearchQuery("");

              navigation.navigate("Page", {
                item,
                title: pageParamsName,
                id: item?.id,
                url: pageName,
                isFromBusinessCard,
              });
            }
          }}
          style={{
            backgroundColor:
              index % 2 === 0
                ? themeColors.background
                : themeColors.alternate,
            borderBottomWidth: 1,
            borderBottomColor: themeColors.border,
            paddingHorizontal: 0,
            paddingVertical: 3,
          }}
        >
          {/* TABLE COLUMNS */}

          <View
            style={{
              flexDirection: "row",
              alignItems: "stretch",
            }}
          >
            {allKeys.map((key: string, idx: number) => {
              const isId = key === "#ID";

              const rawValue = isId
                ? rowNumber
                : item[key];

              const value = formatValue(rawValue);

              const isImage =
                key.toLowerCase() === "image" &&
                item?.[key];

              return (
                <View
                  key={`${key}-${idx}`}
                  style={{
                    width: isId ? 48 : columnWidth,
                    minWidth: isId ? 48 : 110,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    borderRightWidth: 1,
                    borderRightColor: themeColors.border,
                    justifyContent: "center",
                    alignItems: isId ? "center" : "flex-start",
                  }}
                >
                  {isImage ? (
                    <Image
                      source={{ uri: item[key] }}
                      style={{
                        width: 42,
                        height: 42,
                        borderRadius: 7,
                        backgroundColor: themeColors.group,
                      }}
                      resizeMode="cover"
                    />
                  ) : (
                    <Text
                      selectable
                      numberOfLines={2}
                      style={{
                        fontSize: 12,
                        lineHeight: 17,
                        color: isId
                          ? themeColors.secondaryText
                          : themeColors.text,
                        fontWeight: isId ? "700" : "500",
                      }}
                    >
                      {value}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>

          {/* ACTION BUTTONS */}

       {("btn_edit" in item ? item?.btn_edit !== "" : true) &&
                  btnKeys?.length > 0 && (
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        marginTop: 8,
                        gap: 1,
                      }}
                    >
                      {btnKeys?.map((key, idx) => {
                        console.log("Rendering button for key:", key, "with value:", item);
                        const actionValue = item[key];
                        console.log("actionValue", actionValue, key, item[key]);
                        const [left, result] = actionValue.split("/");
                        const { buttonKey, icon, color, label, showLabel, showIcon } = getButtonConfig(key);
                        return (
                          <TouchableOpacity
                            key={`${key}-${idx}`}
                            style={{
                              backgroundColor: authUser ? "#C6C6C6" : color,
                              paddingHorizontal: showLabel ? 10 : 6,
                              paddingVertical: showLabel ? 8 : 6,
                              borderRadius: 4,
                              // Icon only = compact button
                              flexGrow: showLabel ? 1 : 0,
                              maxWidth: showLabel ? screenWidth / 4 : 36,
      
                              minWidth: showLabel ? undefined : 36,
                              height: 32,
      
                              alignItems: "center",
                              justifyContent: "center",
                               marginLeft: 4,
                            }}
                            onPress={async () => {
                              if (authUser) return;
      
                              if (key.startsWith("btn_map")) {
                                const mapUrl =
                                  item[key];
                                console.log("Map URL:", actionValue);
                                if (!actionValue || actionValue.trim() === "") {
                                  Alert.alert(
                                    "Map Error",
                                    "Map URL is empty or invalid."
                                  );
                                  return;
                                }
                                Linking.openURL(mapUrl).catch(error => {
                                  console.log("Map URL open error:", error);
                                });
      
                                return;
                              }
      
                              if (key.startsWith("btn_download")) {
                                if (isDownloading) return;
      
                                if (!item[key] || item[key].trim() === "") {
                                  Alert.alert(
                                    "Download Error",
                                    "Download URL is empty or invalid."
                                  );
                                  return;
                                }
      
                                try {
                                  Linking.openURL(item[key]).catch(error => {
                                    console.log("Map URL open error:", error);
                                  });
                                } catch (error: any) {
                                  setDownloadModalVisible(false);
      
                                  Alert.alert(
                                    "Download Error",
                                    error?.message || "Download failed."
                                  );
                                } finally {
                                  setIsDownloading(false);
                                }
      
                                return;
                              }
                              handleActionButtonPressed(
                                actionValue,
                                label,
                                color,
                                item?.id,
                                item,
                              );
                            }}
                          >
                            {buttonKey.startsWith("btn_download") &&
                              downloadingId === item?.id ? (
                              <ActivityIndicator size="small" color="#FFFFFF" />
                            ) : (
                              <View
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  gap: 4,
                                }}
                              >
                                {showIcon && (
                                  <MaterialIcons
                                    name={icon}
                                    size={16}
                                    color="#FFFFFF"
                                  />
                                )}
      
                                {showLabel && (
                                  <Text
                                    style={{
                                      color: "#FFFFFF",
                                      fontWeight: "600",
                                      fontSize: 12,
                                    }}
                                  >
                                    {label}
                                  </Text>
                                )}
                              </View>
                            )}
      
      
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}

          {/* HTML FOOTER */}

          {item?.html ? (
            <View>
              <MemoizedFooterView
                item={item}
                index={index}
              />
            </View>
          ) : null}
        </TouchableOpacity>
      );
    },
    [
      allKeys,
      columnWidth,
      themeColors,
      formatValue,
      rowNumberMap,
      parsedConfig,
      navigation,
      pageParamsName,
      pageName,
      isFromBusinessCard,
      setSearchQuery,
      getButtonMeta,
      getDynamicLabel,
      handleButtonPress,
      isDownloading,
    ]
  );

  /* ================= EMPTY STATE ================= */

  if (
    !loadingListId &&
    filteredData?.length === 0
  ) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: themeColors.empty,
        }}
      >
        <NoData isShowTop={false} />
      </View>
    );
  }

  /* ================= MAIN TABLE ================= */

  return (
    <View
      style={{
        margin: 4,
        flex: 1,
        backgroundColor: themeColors.background,
        borderWidth: 1,
        borderColor: themeColors.border,
        borderRadius: 7,
        overflow: "hidden",
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={true}
        bounces={false}
        nestedScrollEnabled={true}
        directionalLockEnabled={true}
      >
        <View>
          <FlatList
            data={groupedData}
            bounces={false}
            keyExtractor={(item: any, index: number) =>
              `${item?.title}-${index}`
            }
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={true}
            stickyHeaderIndices={[0]}
            ListHeaderComponent={
              <TableHeader
                allKeys={allKeys}
                columnWidth={columnWidth}
                getHeaderConfig={getHeaderConfig}
                themeColors={themeColors}
              />
            }
            contentContainerStyle={{
              paddingBottom: 20,
            }}
            renderItem={({ item: group }: any) => {
              const isCollapsed =
                !!collapsedGroups[group?.title];

              const subGroups = Object.values(
                group?.children || {}
              ) as any[];

              const groupCount = secondaryGroupKey
                ? subGroups.reduce(
                    (total: number, rows: any[]) =>
                      total + rows.length,
                    0
                  )
                : group?.data?.length || 0;

              return (
                <View>
                  {/* PRIMARY GROUP */}

                  {primaryGroupKey ? (
                    <GroupHeader
                      title={group?.title}
                      count={groupCount}
                      isCollapsed={isCollapsed}
                      themeColors={themeColors}
                      onPress={() =>
                        toggleGroup(group?.title)
                      }
                    />
                  ) : null}

                  {/* GROUP DATA */}

                  {!isCollapsed && (
                    <>
                      {secondaryGroupKey ? (
                        Object.keys(
                          group?.children || {}
                        ).map((subGroupName) => {
                          const subData =
                            group?.children?.[subGroupName];

                          const subKey =
                            `${group?.title}_${subGroupName}`;

                          const subCollapsed =
                            !!collapsedSubGroups[subKey];

                          return (
                            <View key={subKey}>
                              {/* SECONDARY GROUP */}

                              <SubGroupHeader
                                title={subGroupName}
                                count={subData?.length || 0}
                                isCollapsed={subCollapsed}
                                themeColors={themeColors}
                                onPress={() =>
                                  toggleSubGroup(
                                    group?.title,
                                    subGroupName
                                  )
                                }
                              />

                              {/* SECONDARY ROWS */}

                              {!subCollapsed &&
                                subData?.map(
                                  (
                                    rowItem: any,
                                    rowIndex: number
                                  ) => (
                                    <View
                                      key={
                                        rowItem?.id ??
                                        `${subKey}-${rowIndex}`
                                      }
                                    >
                                      {renderItem({
                                        item: rowItem,
                                        index: rowIndex,
                                      })}
                                    </View>
                                  )
                                )}
                            </View>
                          );
                        })
                      ) : (
                        <>
                          {group?.data?.map(
                            (
                              rowItem: any,
                              rowIndex: number
                            ) => (
                              <View
                                key={
                                  rowItem?.id ??
                                  `row-${rowIndex}`
                                }
                              >
                                {renderItem({
                                  item: rowItem,
                                  index: rowIndex,
                                })}
                              </View>
                            )
                          )}
                        </>
                      )}
                    </>
                  )}
                </View>
              );
            }}
          />
        </View>
      </ScrollView>
    </View>
  );
};

export default TableView;
