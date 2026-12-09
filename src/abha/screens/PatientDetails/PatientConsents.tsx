
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import MaterialIcons from "@react-native-vector-icons/material-icons";
import { useAppDispatch } from "../../../store/hooks";
import { getERPListDataThunk } from "../../../store/slices/auth/thunk";
import { ERP_COLOR_CODE } from "../../../utils/constants";
import {
  getERPField as getField,
  matchesERPPatient,
  normalizeERPKey,
  parseERPListRows,
  type ERPRecord,
} from "../../utils/erpRecords";
import { getErrorMessage } from "../../utils/helpers";
import { showToast } from "../../utils/toast";
import FilterTabs from "../Consents/components/FilterTabs";

type ConsentRecord = ERPRecord;
type ConsentSection = "requests" | "approved";

interface PatientConsentsProps {
  patientId?: string;
  abhaDetail: Array<{ field: string; text: string }>;
}

const REQUEST_FILTERS = [
  { id: "all", title: "All" },
  { id: "pending", title: "Pending" },
  { id: "denied", title: "Denied" },
  { id: "expired", title: "Expired" },
];

const APPROVED_FILTERS = [
  { id: "all", title: "All" },
  { id: "granted", title: "Granted" },
  { id: "expired", title: "Expired" },
  { id: "revoked", title: "Revoked" },
];

const normalizeStatus = (value: unknown) =>
  String(value ?? "").trim().toUpperCase();

const displayStatus = (value: unknown, record?: ConsentRecord) => {
  const status = normalizeStatus(value);
  switch (status) {
    case "PENDING":
    case "REQUESTED":
      return "Pending";
    case "GRANTED":
    case "APPROVED":
      return "Granted";
    case "DENIED":
      return "Denied";
    case "EXPIRED":
      return "Expired";
    case "REVOKED":
      return "Revoked";
    case "FAILED":
      return "Failed";
  }

  if (status === "A" || !status) {
    const errorMessage = normalizeStatus(
      record ? getField(record, ["errormessage"]) : undefined,
    );
    if (errorMessage.includes("DENIED")) return "Denied";
    if (errorMessage.includes("EXPIRED")) return "Expired";
    if (errorMessage.includes("REVOKED")) return "Revoked";
    if (errorMessage) return "Failed";

    const artefactIds = record
      ? getField(record, ["consentartefactids"])
      : undefined;
    const hasArtefacts = (() => {
      if (Array.isArray(artefactIds)) {
        return artefactIds.length > 0;
      }
      if (typeof artefactIds !== "string" || !artefactIds.trim()) {
        return false;
      }
      try {
        const parsed: unknown = JSON.parse(artefactIds);
        return Array.isArray(parsed)
          ? parsed.length > 0
          : Boolean(parsed);
      } catch {
        return true;
      }
    })();

    if (hasArtefacts) return "Granted";
    if (
      String(
        record ? getField(record, ["decisionat"]) : "",
      ).trim()
    ) {
      return "Failed";
    }
  }

  return "Pending";
};

const formatDate = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return "-";

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleDateString();
};

const formatDateTime = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) return "";

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString();
};

const getValue = (record: ConsentRecord, keys: string[]) => {
  const value = getField(record, keys);
  return value === null || value === undefined ? "" : String(value).trim();
};

const getStatusTheme = (status: string) => {
  switch (status) {
    case "Granted":
      return { color: "#16845B", background: "#E8F7F0" };
    case "Denied":
    case "Failed":
      return { color: "#C43D4B", background: "#FDEDEF" };
    case "Revoked":
      return { color: "#9254C8", background: "#F4ECFB" };
    case "Expired":
      return { color: "#A66A16", background: "#FFF4DF" };
    default:
      return { color: "#B7791F", background: "#FFF6E5" };
  }
};

const dedupeRequests = (rows: ConsentRecord[]) => {
  const latestByRequestId = new Map<
    string,
    { row: ConsentRecord; updatedAt: number }
  >();
  const uniqueRows: ConsentRecord[] = [];

  rows.forEach(row => {
    const requestId = String(getField(row, ["requestid"]) ?? "").trim();

    if (!requestId) {
      uniqueRows.push(row);
      return;
    }

    const updatedAt =
      Date.parse(
        String(
          getField(row, ["decisionat"]) ||
            getField(row, ["crcreatedat"]) ||
            getField(row, ["createdat"]) ||
            "",
        ),
      ) || 0;

    const previous = latestByRequestId.get(requestId);

    if (!previous || updatedAt >= previous.updatedAt) {
      latestByRequestId.set(requestId, { row, updatedAt });
    }
  });

  const originalOrder = new Map(
    rows.map((row, index) => [
      String(getField(row, ["requestid"]) ?? "").trim() || `row-${index}`,
      index,
    ]),
  );

  const latestRows = [...latestByRequestId.entries()]
    .map(([requestId, value]) => ({
      requestId,
      row: value.row,
      order: originalOrder.get(requestId) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.order - b.order)
    .map(({ row }) => row);

  return [...uniqueRows, ...latestRows];
};

/* -------------------- DETAIL ITEM -------------------- */

interface DetailItemProps {
  label: string;
  value?: string;
  fullWidth?: boolean;
}

const DetailItem: React.FC<DetailItemProps> = ({
  label,
  value,
  fullWidth,
}) => {
  if (!value || value === "-") return null;

  return (
    <View
      style={{
        width: fullWidth ? "100%" : "48%",
        backgroundColor: "#F7F9FC",
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 11,
        marginBottom: 9,
      }}
    >
      <Text
        style={{
          color: "#8490A3",
          fontSize: 10,
          fontWeight: "700",
          letterSpacing: 0.55,
          textTransform: "uppercase",
        }}
      >
        {label}
      </Text>
      <Text
        selectable
        style={{
          color: "#263449",
          fontSize: 12,
          fontWeight: "600",
          lineHeight: 18,
          marginTop: 5,
        }}
      >
        {value}
      </Text>
    </View>
  );
};

/* -------------------- TIMELINE ITEM -------------------- */

interface TimelineEventProps {
  title: string;
  description: string;
  date?: string;
  state: "completed" | "pending" | "failed";
  isLast?: boolean;
}

const TimelineEvent: React.FC<TimelineEventProps> = ({
  title,
  description,
  date,
  state,
  isLast,
}) => {
  const tint =
    state === "completed"
      ? "#16845B"
      : state === "failed"
        ? "#C43D4B"
        : "#B7791F";

  return (
    <View style={{ flexDirection: "row", minHeight: isLast ? 52 : 72 }}>
      <View style={{ width: 26, alignItems: "center" }}>
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor:
              state === "completed"
                ? "#E5F6EF"
                : state === "failed"
                  ? "#FDEDEF"
                  : "#FFF4DF",
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderColor: tint,
          }}
        >
          <MaterialIcons
            name={
              state === "completed"
                ? "check"
                : state === "failed"
                  ? "close"
                  : "schedule"
            }
            size={13}
            color={tint}
          />
        </View>

        {!isLast && (
          <View
            style={{
              width: 1.5,
              flex: 1,
              minHeight: 34,
              backgroundColor: "#E3E8EF",
              marginVertical: 3,
            }}
          />
        )}
      </View>

      <View style={{ flex: 1, paddingLeft: 10, paddingBottom: 16 }}>
        <Text style={{ color: "#263449", fontSize: 12, fontWeight: "700" }}>
          {title}
        </Text>
        <Text
          style={{
            color: "#7B8798",
            fontSize: 11,
            lineHeight: 16,
            marginTop: 3,
          }}
        >
          {description}
        </Text>
        {!!date && (
          <Text
            style={{
              color: "#98A2B3",
              fontSize: 10,
              marginTop: 4,
              fontWeight: "600",
            }}
          >
            {date}
          </Text>
        )}
      </View>
    </View>
  );
};

/* -------------------- MAIN COMPONENT -------------------- */

const PatientConsents: React.FC<PatientConsentsProps> = ({
  patientId,
  abhaDetail,
}) => {
  const dispatch = useAppDispatch();

  const [section, setSection] = useState<ConsentSection>("requests");
  const [requestFilter, setRequestFilter] = useState("all");
  const [approvedFilter, setApprovedFilter] = useState("all");
  const [requests, setRequests] = useState<ConsentRecord[]>([]);
  const [artefacts, setArtefacts] = useState<ConsentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(
    null,
  );

  const getProfileValue = useCallback(
    (fieldName: string) => {
      const normalized = normalizeERPKey(fieldName);

      return (
        abhaDetail.find(item => normalizeERPKey(item.field) === normalized)
          ?.text ?? ""
      ).trim();
    },
    [abhaDetail],
  );

  const address =
    getProfileValue("preferredabhaaddress") ||
    getProfileValue("abhaaddress");

  const abhaNumber = getProfileValue("abhanumber").replace(/\D/g, "");

  const patientReferences = [
    String(patientId ?? "").trim(),
    getProfileValue("patientabhaid"),
  ];

  /* -------------------- LOAD CONSENTS -------------------- */

  const loadConsents = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      const [requestResponse, artefactResponse] = await Promise.all([
        dispatch(
          getERPListDataThunk({
            page: "ConsentRequest",
            fromDate: "",
            toDate: "",
            param: "",
            branch: "",
          }),
        ).unwrap(),

        dispatch(
          getERPListDataThunk({
            page: "ConsentArtefact",
            fromDate: "",
            toDate: "",
            param: "",
            branch: "",
          }),
        ).unwrap(),
      ]);

      const requestRows = dedupeRequests(
        parseERPListRows(requestResponse, "consent").filter(row =>
          matchesERPPatient(row, {
            address,
            abhaNumber,
            patientReferences,
          }),
        ),
      );

      const artefactRows = parseERPListRows(
        artefactResponse,
        "consent",
      ).filter(row =>
        matchesERPPatient(row, {
          address,
          abhaNumber,
          patientReferences,
        }),
      );

      setRequests(requestRows);
      setArtefacts(artefactRows);
    } catch (loadError) {
      const message = getErrorMessage(loadError);
      setError(message);
      showToast("error", "Consent List Failed", message);
    } finally {
      setIsLoading(false);
    }
  }, [abhaNumber, address, dispatch, patientReferences.join("|")]);

  useEffect(() => {
    void loadConsents();
  }, [loadConsents]);

  /* -------------------- FILTER REQUESTS -------------------- */

  const requestRecords = useMemo(() => {
    if (requestFilter === "all") return requests;

    return requests.filter(row => {
      const status = displayStatus(
        getField(row, ["status"]),
        row,
      ).toLowerCase();
      return status === requestFilter;
    });
  }, [requestFilter, requests]);

  /* -------------------- FILTER ARTEFACTS -------------------- */

  const approvedRecords = useMemo(() => {
    const requestById = new Map(
      requests.map(request => [
        String(getField(request, ["requestid"]) ?? ""),
        request,
      ]),
    );

    const joined = artefacts.map(artefact => {
      const requestId = String(getField(artefact, ["requestid"]) ?? "");

      return {
        artefact,
        request: requestById.get(requestId),
      };
    });

    return joined.filter(
      ({ artefact }) =>
        approvedFilter === "all" ||
        displayStatus(
          getField(artefact, ["status"]),
          artefact,
        ).toLowerCase() ===
          approvedFilter,
    );
  }, [approvedFilter, artefacts, requests]);

  const toggleExpanded = (recordId: string) => {
    setExpandedRecordId(current =>
      current === recordId ? null : recordId,
    );
  };

  /* -------------------- CONSENT CARD -------------------- */

  const renderRecord = (
    record: ConsentRecord,
    request?: ConsentRecord,
    isRequest = true,
  ) => {
    const parent = request ?? record;

    const hiuId = getValue(parent, ["hiuid"]);
    const serviceName = getValue(parent, ["hiuname", "servicename"]);
    const purpose = getValue(parent, [
      "purposetext",
      "purpose",
      "purposecode",
    ]);

    const status = displayStatus(
      getField(record, ["status"]),
      record,
    );
    const artefactIds = getField(record, ["consentartefactids"]);

    let firstArtefactId = "";

    if (typeof artefactIds === "string") {
      firstArtefactId = artefactIds.trim();

      try {
        const parsedIds: unknown = JSON.parse(artefactIds);
        if (Array.isArray(parsedIds)) {
          firstArtefactId = String(parsedIds.find(Boolean) ?? "");
        }
      } catch {
        firstArtefactId = artefactIds.trim();
      }
    }

    const id = String(
      getField(record, ["consentartefactid"]) ||
        firstArtefactId ||
        getField(record, [
          "consentrequestid",
          "requestid",
          "crid",
          "caid",
        ]) ||
        "",
    );

    const recordKey = `${isRequest ? "request" : "artefact"}-${id}`;
    const isExpanded = expandedRecordId === recordKey;

    const requestId = getValue(parent, [
      "consentrequestid",
      "requestid",
      "crid",
    ]);

    const artefactId =
      getValue(record, ["consentartefactid", "caid"]) || firstArtefactId;

    const createdAt = getValue(parent, [
      "crcreatedat",
      "createdat",
      "cacreatedat",
      "receivedat",
    ]);

    const decisionAt = getValue(record, [
      "decisionat",
      "approvedat",
      "grantedat",
      "updatedat",
    ]);

    const dateFrom = getValue(parent, ["datefrom"]);
    const dateTo = getValue(parent, ["dateto"]);
    const dataEraseAt = getValue(parent, ["dataeraseat"]);

    const decisionReason = getValue(record, [
      "decisionreason",
      "denialreason",
      "reason",
    ]);

    const statusTheme = getStatusTheme(status);

    const timelineEvents: Array<{
      title: string;
      description: string;
      date?: string;
      state: "completed" | "pending" | "failed";
    }> = [];

    if (createdAt) {
      timelineEvents.push({
        title: "Consent request received",
        description: "The consent request was recorded in the system.",
        date: formatDateTime(createdAt),
        state: "completed",
      });
    }

    if (decisionAt) {
      timelineEvents.push({
        title:
          status === "Denied"
            ? "Consent denied"
            : status === "Revoked"
              ? "Consent revoked"
              : status === "Expired"
                ? "Consent expired"
                : status === "Failed"
                  ? "Consent processing failed"
                  : "Consent decision recorded",
        description:
          decisionReason ||
          (status === "Granted"
            ? "Consent was granted."
            : `Latest recorded status: ${status}.`),
        date: formatDateTime(decisionAt),
        state:
          status === "Denied" || status === "Failed"
            ? "failed"
            : "completed",
      });
    } else if (status === "Pending") {
      timelineEvents.push({
        title: "Awaiting consent decision",
        description: "No decision timestamp is available yet.",
        state: "pending",
      });
    }

    if (dateFrom) {
      timelineEvents.push({
        title: "Data access period starts",
        description: "The requested health-data period begins.",
        date: formatDate(dateFrom),
        state: "completed",
      });
    }

    if (dateTo || dataEraseAt) {
      timelineEvents.push({
        title: dataEraseAt
          ? "Data erase deadline"
          : "Data access period ends",
        description: dataEraseAt
          ? "The recorded data-erasure deadline."
          : "The end date of the requested health-data period.",
        date: formatDate(dataEraseAt || dateTo),
        state: status === "Expired" ? "completed" : "pending",
      });
    }

    return (
      <View
        key={recordKey}
        style={{
          marginBottom: 16,
          marginHorizontal: 12,
          backgroundColor: "#FFFFFF",
          borderRadius: 18,
          borderWidth: 1,
          borderColor: isExpanded ? "#C9D8F0" : "#E8EDF4",
          overflow: "hidden",
          shadowColor: "#172B4D",
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: 0.055,
          shadowRadius: 12,
          elevation: 2,
        }}
      >
        <View style={{ height: 3, backgroundColor: statusTheme.color }} />

        {/* CARD HEADER */}

        <View style={{ padding: 15 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 13,
                backgroundColor: "#EEF4FF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MaterialIcons
                name={isRequest ? "assignment-ind" : "verified-user"}
                size={22}
                color={ERP_COLOR_CODE.ERP_APP_COLOR}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 11, paddingTop: 1 }}>
              <Text
                numberOfLines={1}
                style={{
                  color: "#1D2939",
                  fontSize: 14,
                  fontWeight: "800",
                }}
              >
                {serviceName || (hiuId ? `HIU ${hiuId}` : "Health service")}
              </Text>

              <Text
                numberOfLines={1}
                style={{
                  color: "#8490A3",
                  fontSize: 10,
                  marginTop: 4,
                }}
              >
                {hiuId ? `HIU ID: ${hiuId}` : "Health Information User"}
              </Text>
            </View>

            <View
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 20,
                backgroundColor: statusTheme.background,
              }}
            >
              <Text
                style={{
                  color: statusTheme.color,
                  fontSize: 10,
                  fontWeight: "800",
                }}
              >
                {status.toUpperCase()}
              </Text>
            </View>
          </View>

          {/* PURPOSE PANEL */}

          <View
            style={{
              marginTop: 14,
              padding: 11,
              borderRadius: 12,
              backgroundColor: "#F7F9FC",
              flexDirection: "row",
              alignItems: "flex-start",
            }}
          >
            <MaterialIcons
              name="info-outline"
              size={17}
              color="#667085"
            />

            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text
                style={{
                  color: "#98A2B3",
                  fontSize: 9,
                  fontWeight: "800",
                  letterSpacing: 0.6,
                }}
              >
                CONSENT PURPOSE
              </Text>

              <Text
                style={{
                  color: "#344054",
                  fontSize: 12,
                  fontWeight: "600",
                  lineHeight: 18,
                  marginTop: 3,
                }}
              >
                {purpose || "Consent for health information"}
              </Text>
            </View>
          </View>

          {/* PATIENT AND REQUEST DATE */}

          <View style={{ flexDirection: "row", marginTop: 13 }}>
            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <MaterialIcons
                name="person-outline"
                size={15}
                color="#8490A3"
              />

              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={{ color: "#98A2B3", fontSize: 9 }}>
                  PATIENT
                </Text>

                <Text
                  numberOfLines={1}
                  style={{
                    color: "#475467",
                    fontSize: 11,
                    fontWeight: "600",
                    marginTop: 2,
                  }}
                >
                  {String(
                    getField(parent, ["patientname", "abhaaddress"]) ??
                      "Patient",
                  )}
                </Text>
              </View>
            </View>

            <View
              style={{
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
              }}
            >
              <MaterialIcons
                name="event"
                size={15}
                color="#8490A3"
              />

              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={{ color: "#98A2B3", fontSize: 9 }}>
                  REQUEST DATE
                </Text>

                <Text
                  style={{
                    color: "#475467",
                    fontSize: 11,
                    fontWeight: "600",
                    marginTop: 2,
                  }}
                >
                  {formatDate(createdAt)}
                </Text>
              </View>
            </View>
          </View>

          {/* REFERENCE AND VALIDITY */}

          <View
            style={{
              marginTop: 13,
              paddingTop: 11,
              borderTopWidth: 1,
              borderTopColor: "#EEF1F5",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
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
                name="tag"
                size={14}
                color="#98A2B3"
              />

              <Text
                numberOfLines={1}
                style={{
                  color: "#8490A3",
                  fontSize: 10,
                  marginLeft: 5,
                  flex: 1,
                }}
              >
                Ref: {id || "Not available"}
              </Text>
            </View>

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginLeft: 8,
              }}
            >
              <MaterialIcons
                name="schedule"
                size={14}
                color="#98A2B3"
              />

              <Text
                style={{
                  color: "#8490A3",
                  fontSize: 10,
                  marginLeft: 4,
                }}
              >
                Until {formatDate(dateTo || dataEraseAt)}
              </Text>
            </View>
          </View>
        </View>

        {/* EXPAND / COLLAPSE */}

        <View
          style={{
            backgroundColor: isExpanded ? "#F7F9FC" : "#FBFCFE",
            borderTopWidth: 1,
            borderTopColor: "#EEF1F5",
          }}
        >
          <TouchableOpacity
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ expanded: isExpanded }}
            onPress={() => toggleExpanded(recordKey)}
            style={{
              minHeight: 44,
              paddingHorizontal: 14,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: isExpanded ? "#F7F9FC" : "#FFFFFF",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <MaterialIcons
                name="verified-user"
                size={16}
                color={ERP_COLOR_CODE.ERP_APP_COLOR}
              />

              <Text
                style={{
                  marginLeft: 7,
                  color: "#344054",
                  fontSize: 11,
                  fontWeight: "700",
                }}
              >
                {isExpanded
                  ? "Hide consent details"
                  : "View consent details"}
              </Text>

              <View
                style={{
                  marginLeft: 8,
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 20,
                  backgroundColor: statusTheme.background,
                }}
              >
                <Text
                  style={{
                    color: statusTheme.color,
                    fontSize: 9,
                    fontWeight: "800",
                  }}
                >
                  {status.toUpperCase()}
                </Text>
              </View>
            </View>

            <MaterialIcons
              name={
                isExpanded
                  ? "keyboard-arrow-up"
                  : "keyboard-arrow-down"
              }
              size={21}
              color="#667085"
            />
          </TouchableOpacity>

          {/* EXPANDED CONTENT */}

          {isExpanded && (
            <View
              style={{
                paddingHorizontal: 14,
                paddingTop: 14,
                paddingBottom: 8,
                borderTopWidth: 1,
                borderTopColor: "#EEF1F5",
              }}
            >
              <View style={{ marginBottom: 12 }}>
                <Text
                  style={{
                    color: "#263449",
                    fontSize: 13,
                    fontWeight: "800",
                  }}
                >
                  Consent information
                </Text>

                <Text
                  style={{
                    color: "#98A2B3",
                    fontSize: 10,
                    marginTop: 3,
                  }}
                >
                  Identifiers and consent parameters received from the record
                </Text>
              </View>

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  justifyContent: "space-between",
                }}
              >
                <DetailItem
                  label="Request ID"
                  value={requestId || id}
                />

                <DetailItem
                  label="Consent artefact ID"
                  value={artefactId}
                />

                <DetailItem
                  label="HIU ID"
                  value={hiuId}
                />

                <DetailItem
                  label="HIU / Health facility"
                  value={serviceName}
                />

                <DetailItem
                  label="Patient / ABHA address"
                  value={getValue(parent, [
                    "patientname",
                    "abhaaddress",
                  ])}
                  fullWidth
                />

                <DetailItem
                  label="Purpose"
                  value={purpose}
                  fullWidth
                />

                <DetailItem
                  label="Health data from"
                  value={formatDate(dateFrom)}
                />

                <DetailItem
                  label="Health data through"
                  value={formatDate(dateTo)}
                />

                <DetailItem
                  label="Data erase deadline"
                  value={formatDate(dataEraseAt)}
                />

                <DetailItem
                  label="Decision reason"
                  value={decisionReason}
                  fullWidth
                />
              </View>

              {/* CURRENT STATUS */}

              <View
                style={{
                  marginTop: 5,
                  marginBottom: 12,
                  borderRadius: 12,
                  padding: 12,
                  backgroundColor: "#F8FAFC",
                  flexDirection: "row",
                  alignItems: "center",
                }}
              >
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 9,
                    backgroundColor: statusTheme.background,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <MaterialIcons
                    name="shield"
                    size={17}
                    color={statusTheme.color}
                  />
                </View>

                <View style={{ flex: 1, marginLeft: 9 }}>
                  <Text
                    style={{
                      color: "#667085",
                      fontSize: 9,
                      fontWeight: "700",
                      textTransform: "uppercase",
                      letterSpacing: 0.5,
                    }}
                  >
                    Current consent status
                  </Text>

                  <Text
                    style={{
                      color: statusTheme.color,
                      fontSize: 13,
                      fontWeight: "800",
                      marginTop: 2,
                    }}
                  >
                    {status}
                  </Text>
                </View>
              </View>

              {/* CONSENT TIMELINE */}

              <View
                style={{
                  borderTopWidth: 1,
                  borderTopColor: "#EEF1F5",
                  paddingTop: 14,
                }}
              >
                <View style={{ marginBottom: 14 }}>
                  <Text
                    style={{
                      color: "#263449",
                      fontSize: 13,
                      fontWeight: "800",
                    }}
                  >
                    Consent lifecycle
                  </Text>

                  <Text
                    style={{
                      color: "#98A2B3",
                      fontSize: 10,
                      marginTop: 3,
                    }}
                  >
                    Timeline based on timestamps available in this consent
                    record
                  </Text>
                </View>

                {timelineEvents.length > 0 ? (
                  timelineEvents.map((event, index) => (
                    <TimelineEvent
                      key={`${event.title}-${index}`}
                      title={event.title}
                      description={event.description}
                      date={event.date}
                      state={event.state}
                      isLast={index === timelineEvents.length - 1}
                    />
                  ))
                ) : (
                  <View
                    style={{
                      padding: 12,
                      borderRadius: 10,
                      backgroundColor: "#F7F9FC",
                      flexDirection: "row",
                      alignItems: "center",
                    }}
                  >
                    <MaterialIcons
                      name="info-outline"
                      size={17}
                      color="#8490A3"
                    />

                    <Text
                      style={{
                        color: "#8490A3",
                        fontSize: 11,
                        marginLeft: 8,
                        flex: 1,
                        lineHeight: 16,
                      }}
                    >
                      Timeline timestamps are not available for this record.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          )}
        </View>
      </View>
    );
  };

  const visibleRecords =
    section === "requests" ? requestRecords : approvedRecords;

  return (
    <View style={{ paddingTop: 12, paddingBottom: 24 }}>
      {/* REDESIGNED TOP HEADER + TABS */}

      <View style={{ paddingHorizontal: 16, paddingBottom: 14 }}>
        <Text
          style={{
            color: "#1D2939",
            fontSize: 19,
            fontWeight: "800",
          }}
        >
          Patient Consents
        </Text>

        <Text
          style={{
            color: "#8490A3",
            fontSize: 11,
            marginTop: 4,
          }}
        >
          Manage and review health data consent permissions
        </Text>

        <View
          style={{
            flexDirection: "row",
            padding: 4,
            marginTop: 15,
            borderRadius: 14,
            backgroundColor: "#EEF2F7",
          }}
        >
          {/* REQUESTS TAB */}

          <TouchableOpacity
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: section === "requests" }}
            onPress={() => {
              setSection("requests");
              setExpandedRecordId(null);
            }}
            style={{
              flex: 1,
              minHeight: 46,
              borderRadius: 11,
              backgroundColor:
                section === "requests" ? "#FFFFFF" : "transparent",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              shadowColor:
                section === "requests" ? "#172B4D" : "transparent",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: section === "requests" ? 0.08 : 0,
              shadowRadius: 5,
              elevation: section === "requests" ? 2 : 0,
            }}
          >
            <MaterialIcons
              name="inbox"
              size={17}
              color={
                section === "requests"
                  ? ERP_COLOR_CODE.ERP_APP_COLOR
                  : "#8490A3"
              }
            />

            <Text
              style={{
                color:
                  section === "requests" ? "#263449" : "#8490A3",
                fontSize: 12,
                fontWeight: "800",
                marginLeft: 7,
              }}
            >
              Requests
            </Text>

            <View
              style={{
                marginLeft: 7,
                minWidth: 21,
                height: 21,
                paddingHorizontal: 5,
                borderRadius: 11,
                backgroundColor:
                  section === "requests" ? "#EAF1FF" : "#E2E7EF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  color:
                    section === "requests"
                      ? ERP_COLOR_CODE.ERP_APP_COLOR
                      : "#8490A3",
                  fontSize: 10,
                  fontWeight: "800",
                }}
              >
                {requests.length}
              </Text>
            </View>
          </TouchableOpacity>

          {/* APPROVED TAB */}

          <TouchableOpacity
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: section === "approved" }}
            onPress={() => {
              setSection("approved");
              setExpandedRecordId(null);
            }}
            style={{
              flex: 1,
              minHeight: 46,
              borderRadius: 11,
              backgroundColor:
                section === "approved" ? "#FFFFFF" : "transparent",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              shadowColor:
                section === "approved" ? "#172B4D" : "transparent",
              shadowOffset: { width: 0, height: 2 },
              shadowOpacity: section === "approved" ? 0.08 : 0,
              shadowRadius: 5,
              elevation: section === "approved" ? 2 : 0,
            }}
          >
            <MaterialIcons
              name="verified-user"
              size={17}
              color={
                section === "approved"
                  ? ERP_COLOR_CODE.ERP_APP_COLOR
                  : "#8490A3"
              }
            />

            <Text
              style={{
                color:
                  section === "approved" ? "#263449" : "#8490A3",
                fontSize: 12,
                fontWeight: "800",
                marginLeft: 7,
              }}
            >
              Approved
            </Text>

            <View
              style={{
                marginLeft: 7,
                minWidth: 21,
                height: 21,
                paddingHorizontal: 5,
                borderRadius: 11,
                backgroundColor:
                  section === "approved" ? "#EAF1FF" : "#E2E7EF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  color:
                    section === "approved"
                      ? ERP_COLOR_CODE.ERP_APP_COLOR
                      : "#8490A3",
                  fontSize: 10,
                  fontWeight: "800",
                }}
              >
                {artefacts.length}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      </View>

      {/* FILTER TABS */}

      <FilterTabs
        data={
          section === "requests"
            ? REQUEST_FILTERS
            : APPROVED_FILTERS
        }
        selected={
          section === "requests"
            ? requestFilter
            : approvedFilter
        }
        onChange={value => {
          if (section === "requests") {
            setRequestFilter(value);
          } else {
            setApprovedFilter(value);
          }

          setExpandedRecordId(null);
        }}
      />

      {/* REFRESH */}

      <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => void loadConsents()}
          disabled={isLoading}
          style={{
            alignSelf: "flex-end",
            flexDirection: "row",
            alignItems: "center",
            padding: 8,
          }}
        >
          <MaterialIcons
            name="refresh"
            size={18}
            color={ERP_COLOR_CODE.ERP_APP_COLOR}
          />

          <Text
            style={{
              color: ERP_COLOR_CODE.ERP_APP_COLOR,
              marginLeft: 4,
            }}
          >
            Refresh
          </Text>
        </TouchableOpacity>
      </View>

      {/* LOADING */}

      {isLoading ? (
        <ActivityIndicator
          color={ERP_COLOR_CODE.ERP_APP_COLOR}
          style={{ marginVertical: 36 }}
        />
      ) : error && requests.length === 0 && artefacts.length === 0 ? (
        /* ERROR */

        <View style={{ alignItems: "center", padding: 24 }}>
          <Text style={{ color: "#667085", textAlign: "center" }}>
            {error}
          </Text>

          <TouchableOpacity
            onPress={() => void loadConsents()}
            style={{ padding: 12 }}
          >
            <Text
              style={{
                color: ERP_COLOR_CODE.ERP_APP_COLOR,
                fontWeight: "700",
              }}
            >
              Try again
            </Text>
          </TouchableOpacity>
        </View>
      ) : visibleRecords.length === 0 ? (
        /* EMPTY STATE */

        <Text
          style={{
            color: "#667085",
            textAlign: "center",
            padding: 28,
          }}
        >
          No consent{" "}
          {section === "requests" ? "requests" : "artefacts"} found for this
          patient.
        </Text>
      ) : section === "requests" ? (
        requestRecords.map(record => renderRecord(record))
      ) : (
        approvedRecords.map(({ artefact, request }) =>
          renderRecord(artefact, request, false),
        )
      )}
    </View>
  );
};

export default PatientConsents;
