import MaterialIcons from '@react-native-vector-icons/material-icons';
import React, { useEffect, useRef, useState } from 'react';
import {
    SafeAreaView,
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Image,
    ScrollView,
    FlatList,
    Platform,

} from 'react-native';
import { ERP_COLOR_CODE } from '../../../utils/constants';
import { CommonActions, useNavigation } from "@react-navigation/native";
import Header from '../../Components/Header';
import {
    CareContextLinkStatusResponse,
    useLinkCareContextMutation,
    usePollCareContextLinkStatusMutation,
} from '../../redux/api/linkCareContextApi';
import { showToast } from '../../utils/toast';
import { useSelector } from 'react-redux';
import { useCreateSessionMutation } from '../../redux/api/sessionApi';
import { hideLoader, showLoader } from '../../redux/slices/loaderSlice';
import { clearLinkToken } from '../../redux/slices/abhaSlice';
import {
    generateGUID,
    getErrorMessage,
    M2_BASE_URL_API_HIP,
} from '../../utils/helpers';
import { getSavePagePayload, savePageApi } from '../../redux/api/savePageApi';
import type { LinkCareContextPayload } from '../../redux/api/linkCareContextApi';
import { useAppDispatch } from '../../../store/hooks';
import { getERPListDataThunk } from '../../../store/slices/auth/thunk';
import { parseERPListRows } from '../../utils/erpRecords';

 
interface CareContextItem {
    referenceNumber: string;
    display: string;
    hiType: string;
}

type CareContextLinkState = 'idle' | 'pending' | 'linked' | 'failed';

const CARE_CONTEXT_STATUS_POLL_INTERVAL_MS = 2_000;
const CARE_CONTEXT_STATUS_POLL_TIMEOUT_MS = 60_000;

const SANDBOX_CARE_CONTEXTS: CareContextItem[] = [
    {
        referenceNumber: 'c7e95611-3d63-41bb-bd90-d11d0b1cb0b2',
        display: 'Sandbox test prescription 1',
        hiType: 'Prescription',
    },
    {
        referenceNumber: '8dd392ae-f94d-4b47-a08f-bbc07afdaae7',
        display: 'Sandbox test prescription 2',
        hiType: 'Prescription',
    },
    {
        referenceNumber: '711bd3a2-7b44-433c-95fe-8b5a67673089',
        display: 'Sandbox test prescription 3',
        hiType: 'Prescription',
    },
    {
        referenceNumber: '711bd3a2-7b44-433c-95fe-8b5a67673088',
        display: 'Sandbox test diagnostic report',
        hiType: 'DiagnosticReport',
    },
];

const isAbdmSandbox = (() => {
    try {
        return new URL(M2_BASE_URL_API_HIP).hostname === 'dev.abdm.gov.in';
    } catch {
        return false;
    }
})();

const LinkCareContextScreen = ({ route }: any) => {
    const { abhaDetail } = route.params || {};


    const baseURL = useSelector((state: any) => state.auth.user?.companyLink)
    const baseUrl = baseURL.substring(0, baseURL.lastIndexOf("/") + 1);
    const url = new URL(baseUrl).origin;
    const dispatch = useAppDispatch();
    const erpToken = useSelector((state: any) => state.auth.user?.token);
    const selectedXCMID = useSelector((state: any) => state.abha.selectedXCMID);

    const [linkCareContext, { isLoading }] =
        useLinkCareContextMutation();
    const [pollCareContextLinkStatus] =
        usePollCareContextLinkStatusMutation();
    const [
        createSession
    ] = useCreateSessionMutation();


    const navigation = useNavigation();
    const [selectedRecords, setSelectedRecords] = useState<string[]>([]);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [linkRequestId, setLinkRequestId] = useState<string>();
    const [linkStatus, setLinkStatus] = useState<CareContextLinkState>('idle');
    const [linkStatusMessage, setLinkStatusMessage] = useState('');
    const [isCheckingLinkStatus, setIsCheckingLinkStatus] = useState(false);
    const hasReturnedToList = useRef(false);
    const [careContextList, setCareContextList] = useState<CareContextItem[]>(
        isAbdmSandbox ? SANDBOX_CARE_CONTEXTS : [],
    );

    useEffect(() => {
        if (isAbdmSandbox) {
            return;
        }

        let active = true;
        const loadHospitalCareContexts = async () => {
            try {
                const response = await dispatch(getERPListDataThunk({
                    page: 'CareContext',
                    fromDate: '',
                    toDate: '',
                    param: '',
                    branch: '',
                })).unwrap();
                const rows = parseERPListRows(response, 'care context');
                const records = rows
                    .map((row: Record<string, unknown>) => ({
                        referenceNumber: String(
                            row.referenceNumber ??
                            row.carecontextreference ??
                            row.careContextReference ??
                            row.referencenumber ??
                            '',
                        ).trim(),
                        display: String(
                            row.display ??
                            row.carecontextname ??
                            row.careContextName ??
                            row.displayname ??
                            '',
                        ).trim(),
                        hiType: String(
                            row.hiType ??
                            row.hitype ??
                            'HealthDocumentRecord',
                        ).trim(),
                    }))
                    .filter(item =>
                        item.referenceNumber &&
                        item.display,
                    );
                if (active) {
                    setCareContextList(records);
                }
            } catch (error) {
                if (active) {
                    showToast(
                        'error',
                        'Care Context Records Failed',
                        getErrorMessage(error),
                    );
                }
            }
        };
        void loadHospitalCareContexts();
        return () => {
            active = false;
        };
    }, [dispatch]);


    const getValue = (fieldName: any) => {
        if (!Array.isArray(abhaDetail) || abhaDetail.length === 0) {
            return;
        }
        const fieldMap = Object.fromEntries(
            abhaDetail.map(item => [item.field, item.text])
        );
        return fieldMap[fieldName];
    };

    const saveCareContextStatus = async (
        requestId: string,
        payload: LinkCareContextPayload,
        status: 'pending' | 'linked' | 'failed',
        linkStatus: string,
        submittedAt: string,
    ) => {
        if (!erpToken) {
            throw new Error('ERP session token is unavailable.');
        }

        const updatedAt = new Date().toISOString();
        const careContexts = payload.patient.flatMap(group =>
            group.careContexts.map(context => ({
                ...context,
                hiType: group.hiType,
            })),
        );
        const record = {
            lcid: '',
            requestid: requestId,
            patientreference: payload.patient[0]?.referenceNumber ?? '',
            patientname: [
                getValue('firstname'),
                getValue('middlename'),
                getValue('lastname'),
            ].filter(Boolean).join(' '),
            abhanumber: payload.abhaNumber,
            abhaaddress: payload.abhaAddress,
            hipid: String(selectedXCMID ?? ''),
            status: 'A',
            carecontextcount: String(careContexts.length),
            carecontexts: JSON.stringify(careContexts),
            createdat: submittedAt,
            completedat: status === 'pending' ? '' : updatedAt,
            errormessage: status === 'failed' ? linkStatus : '',
        };
        const request = dispatch(savePageApi.endpoints.savePage.initiate(
            getSavePagePayload(erpToken, 'LinkCareContextRequest', JSON.stringify(record)),
        ));

        try {
            const response = await request.unwrap();
            if (
                response.success !== undefined &&
                Number(response.success) !== 1
            ) {
                throw new Error(
                    response.message || 'The LinkCareContextRequest record could not be saved.',
                );
            }
        } finally {
            request.reset();
        }
    };

    const persistCareContextStatus = async (
        requestId: string,
        payload: LinkCareContextPayload,
        status: 'pending' | 'linked' | 'failed',
        linkStatus: string,
        submittedAt: string,
    ): Promise<boolean> => {
        try {
            await saveCareContextStatus(
                requestId,
                payload,
                status,
                linkStatus,
                submittedAt,
            );
            return true;
        } catch (error) {
            console.error('[ABHA care context] ERP persistence failed', {
                requestId,
                status,
                name: error instanceof Error ? error.name : 'UnknownError',
            });
            showToast(
                'error',
                'Care Context Status Not Saved',
                getErrorMessage(error),
            );
            return false;
        }
    };

    const buildPayload = (
        selectedItems: CareContextItem[],
        patient: {
            abhaNumber: string;
            abhaAddress: string;
            patientId: string;
        },
    ) => {
        const grouped: Record<string, CareContextItem[]> = {};

        // Group by hiType
        selectedItems.forEach(item => {
            if (!grouped[item.hiType]) {
                grouped[item.hiType] = [];
            }

            grouped[item.hiType].push(item);
        });

        return {
            abhaNumber: patient.abhaNumber.replace(/-/g, ''),
            abhaAddress: patient.abhaAddress,

            patient: Object.entries(grouped).map(
                ([hiType, records]) => ({
                    referenceNumber: patient.patientId,
                    display: patient.patientId,

                    careContexts: records.map(record => ({
                        referenceNumber: record.referenceNumber,
                        display: record.display,
                    })),

                    hiType,
                    count: records.length,
                }),
            ),
        };
    };

    const toggleRecord = (id: string) => {
        setSelectedRecords(prev => {
            if (prev.includes(id)) {
                return prev.filter(x => x !== id);
            }

            return [...prev, id];
        });
    };

    const toggleSelection = (item: any) => {
        setSelectedIds(prev => {
            if (prev.includes(item.referenceNumber)) {
                return prev.filter(
                    id => id !== item.referenceNumber,
                );
            }

            return [...prev, item.referenceNumber];
        });
    };

    const applyCareContextStatus = (
        result: CareContextLinkStatusResponse,
    ) => {
        if (result.status === 'pending') {
            if (!hasReturnedToList.current) {
                setLinkStatus('pending');
                setLinkStatusMessage('Waiting for ABDM to confirm the care-context link.');
            }
            return false;
        }

        if (
            result.linkStatus?.trim().toLowerCase() ===
            'successfully linked care context'
        ) {
            if (!hasReturnedToList.current) {
                setLinkStatus('linked');
                setLinkStatusMessage('Care context linked successfully.');
            }
            showToast('success', 'Care Context Linked', 'ABDM confirmed the link.');
            return true;
        }

        if (!hasReturnedToList.current) {
            setLinkStatus('failed');
            setLinkStatusMessage(
                result.linkStatus
                    ? `ABDM could not link the care context: ${result.linkStatus}`
                    : 'ABDM could not link the care context.',
            );
        }
        showToast(
            'error',
            'Care Context Link Failed',
            result.linkStatus || 'ABDM reported a link failure.',
        );
        return true;
    };

    const pollCareContextStatus = async (requestId: string) => {
        setIsCheckingLinkStatus(true);
        try {
            const result = await pollCareContextLinkStatus(requestId).unwrap();
            applyCareContextStatus(result);
        } catch {
            showToast(
                'error',
                'Status Check Failed',
                'Could not retrieve the ABDM callback status. Try again.',
            );
        } finally {
            setIsCheckingLinkStatus(false);
        }
    };

    const waitForCareContextStatus = async (
        requestId: string,
    ): Promise<CareContextLinkStatusResponse | undefined> => {
        const deadline = Date.now() + CARE_CONTEXT_STATUS_POLL_TIMEOUT_MS;
        if (!hasReturnedToList.current) {
            setIsCheckingLinkStatus(true);
        }

        try {
            while (Date.now() < deadline) {
                const result = await pollCareContextLinkStatus(requestId).unwrap();
                if (applyCareContextStatus(result)) {
                    return result;
                }

                await new Promise<void>(resolve =>
                    setTimeout(resolve, CARE_CONTEXT_STATUS_POLL_INTERVAL_MS),
                );
            }

            if (!hasReturnedToList.current) {
                setLinkStatusMessage(
                    'Still waiting for ABDM. Use Check Link Status to check again.',
                );
            }
            return undefined;
        } catch {
            if (!hasReturnedToList.current) {
                setLinkStatusMessage(
                    'The request is pending, but its status could not be checked. Try again.',
                );
            }
            return undefined;
        } finally {
            if (!hasReturnedToList.current) {
                setIsCheckingLinkStatus(false);
            }
        }
    };

    const resetToList = () => {
        const listRoute = [...navigation.getState().routes]
            .reverse()
            .find(routeItem => routeItem.name === 'List');

        if (!listRoute) {
            showToast(
                'error',
                'Navigation Failed',
                'The List page is not available in the current navigation stack.',
            );
            return;
        }

        hasReturnedToList.current = true;
        navigation.dispatch(CommonActions.reset({
            index: 0,
            routes: [{ name: 'List', params: listRoute.params }],
        }));
    };

    const onLinkCareContext = async () => {
        if (linkStatus === 'pending' && linkRequestId) {
            await pollCareContextStatus(linkRequestId);
            return;
        }

        if (selectedIds.length === 0) {
            showToast('error', 'Care contexts', 'Please select at least one.');
            return;
        }

        setLinkRequestId(undefined);
        setLinkStatus('idle');
        setLinkStatusMessage('');
        hasReturnedToList.current = false;
        let linkRequestAccepted = false;
        let requestWasSaved = false;
        let payload: LinkCareContextPayload | undefined;
        const requestId = generateGUID();
        const submittedAt = new Date().toISOString();

        try {
            dispatch(showLoader());
            if (!erpToken) {
                throw new Error('ERP session token is unavailable.');
            }

            const selectedItems = careContextList.filter(item =>
                selectedIds.includes(item.referenceNumber),
            );
            if (selectedItems.length === 0) {
                throw new Error('The selected care-context records are unavailable.');
            }

            const requestPayload = buildPayload(selectedItems, {
                abhaNumber: getValue("abhanumber"),
                abhaAddress: getValue("preferredabhaaddress"),
                patientId: getValue("patientabhaid"),
            });
            payload = requestPayload;

            requestWasSaved = await persistCareContextStatus(
                requestId,
                requestPayload,
                'pending',
                '',
                submittedAt,
            );
            if (!requestWasSaved) {
                return;
            }

            setLinkRequestId(requestId);
            setLinkStatus('pending');
            setLinkStatusMessage(
                'Request is saved. Waiting for ABDM to confirm the link.',
            );

            await createSession().unwrap();
            await linkCareContext({
                requestId,
                payload: requestPayload,
            }).unwrap();
            linkRequestAccepted = true;
            setLinkStatusMessage(
                'Request accepted. Waiting for ABDM to confirm the link.',
            );
            dispatch(clearLinkToken());
            dispatch(hideLoader());
            resetToList();
            const result = await waitForCareContextStatus(requestId);
            if (result) {
                const isLinked =
                    result.linkStatus?.trim().toLowerCase() ===
                    'successfully linked care context';
                await persistCareContextStatus(
                    requestId,
                    requestPayload,
                    isLinked ? 'linked' : 'failed',
                    result.linkStatus || result.error || 'ABDM could not link the care context.',
                    submittedAt,
                );
            }
        } catch (error) {
            if (linkRequestAccepted) {
                setLinkStatus('pending');
                setLinkStatusMessage(
                    'The request was accepted. Check its status from the List page later.',
                );
            } else {
                const message = getErrorMessage(error);
                setLinkStatus('failed');
                setLinkStatusMessage(message);
                if (requestWasSaved && payload) {
                    await persistCareContextStatus(
                        requestId,
                        payload,
                        'failed',
                        message,
                        submittedAt,
                    );
                }
            }
        } finally {
            dispatch(hideLoader());
            dispatch(clearLinkToken())
        }
    };

    const formatDate = (date: string) => {
        if (!date) return "-";

        return date.split(" ")[0];
    };
    return (
        <SafeAreaView style={[styles.container, {
            backgroundColor: ERP_COLOR_CODE.ERP_APP_COLOR
        }]}>
            {/* Header */}

            <ScrollView
                stickyHeaderIndices={[0]}
                showsVerticalScrollIndicator={false}
                bounces={false}
                style={{
                    backgroundColor: '#F5F7FA'
                }}
                contentContainerStyle={{
                    paddingBottom: 40,
                }}>

                <Header title="Link Care Context"
                    isMenu={false}
                    isSearch={false}
                    isShare={false}
                    handleShare={() => {

                    }} />

                {/* Patient Card */}

                <View style={styles.card}>

                    <Text style={styles.sectionTitle}>
                        👤 Patient Details
                    </Text>

                    <View style={styles.topRow}>



                        <View style={{ flex: 1 }}>

                            <View style={styles.nameRow}>
                                <Text style={styles.name}>
                                    {getValue("firstname")} {getValue("middlename")} {getValue("lastname")}
                                </Text>
                            </View>

                            {/* {detailRow(
                                'ABHA No.',
                                patient.abhaNumber,
                            )} */}

                            {/* {detailRow(
                                'ABHA Ad.',
                                patient.abhaAddress,
                            )} */}

                            {detailRow(
                                'Date of Birth',
                                formatDate(getValue("dob")),
                            )}

                            {detailRow(
                                'Gender',
                                getValue("gender"),
                            )}

                            {detailRow(
                                'Patient ID',
                                getValue("patientabhaid")
                            )}

                        </View>
                    </View>

                </View>

                {/* <View style={styles.card}>

                    <View style={styles.titleRow}>

                        <Text style={styles.sectionTitle}>
                            📑 Select Health Records
                        </Text>

                        <View style={styles.countBadge}>
                            <Text style={styles.countText}>
                                {selectedRecords.length} Selected
                            </Text>
                        </View>

                    </View>

                    <Text style={styles.smallText}>
                        Choose the records that will be linked with
                        patient's ABHA.
                    </Text>

                    <FlatList
                        data={records}
                        scrollEnabled={false}
                        keyExtractor={item => item.id}
                        ItemSeparatorComponent={() => (
                            <View style={{ height: 12 }} />
                        )}
                        renderItem={({ item }) => {
                            const checked =
                                selectedRecords.includes(item.id);

                            return (
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    style={styles.recordCard}
                                    onPress={() =>
                                        toggleRecord(item.id)
                                    }>

                                    <View
                                    >

                                        <MaterialIcons
                                            name={checked ? 'check-box' : 'check-box-outline-blank'}
                                            size={20}
                                            color={checked ? 'blue' : '#ccc'}
                                        />



                                    </View>

                                    <View style={styles.fileIcon}>
                                        <Text style={{ fontSize: 16 }}>
                                            📄
                                        </Text>
                                    </View>

                                    <View style={{ flex: 1 }}>

                                        <Text style={styles.recordTitle}>
                                            {item.display}
                                        </Text>

                                        <Text style={styles.reference}>
                                            {item.referenceNumber}
                                        </Text>

                                    </View>

                                    <View style={styles.typeBadge}>
                                        <Text style={styles.typeText}>
                                            {item.hiType}
                                        </Text>
                                    </View>

                                </TouchableOpacity>
                            );
                        }}
                    />

                </View> */}

                {/* ===================== Care Context ===================== */}

                <View style={styles.card}>
                    <View style={styles.cardHeader}>
                        <MaterialIcons
                            name="medical-services"
                            size={22}
                            color="#5B2EFF"
                        />

                        <Text style={styles.cardTitle}>
                            Care Contexts
                        </Text>
                    </View>

                    <Text style={styles.sectionDescription}>
                        Select one or more records that you want to
                        link with this patient's ABHA.
                    </Text>
                    <Text style={styles.sandboxDataNotice}>
                        {isAbdmSandbox
                            ? 'Sandbox demo records only. These are test fixtures, not real hospital records.'
                            : 'No real hospital records are connected for Care Context linking in this environment.'}
                    </Text>

                    <FlatList
                        data={careContextList}
                        keyExtractor={(item) => item.referenceNumber}
                        scrollEnabled={false}
                        ListEmptyComponent={
                            <Text style={styles.emptyCareContexts}>
                                No Care Context records available.
                            </Text>
                        }
                        renderItem={({ item }) => {
                            const selected = selectedIds.includes(
                                item.referenceNumber,
                            );

                            return (
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    style={styles.recordCard}
                                    onPress={() =>
                                        toggleSelection(item)
                                    }>

                                    <View
                                    >

                                        <MaterialIcons
                                            name={selected ? 'check-box' : 'check-box-outline-blank'}
                                            size={20}
                                            color={selected ? 'blue' : '#ccc'}
                                        />



                                    </View>

                                    <View style={styles.fileIcon}>
                                        <Text style={{ fontSize: 16 }}>
                                            📄
                                        </Text>
                                    </View>

                                    <View style={{ flex: 1 }}>

                                        <Text style={styles.recordTitle}>
                                            {item.display}
                                        </Text>

                                        <Text style={styles.reference}>
                                            {item.referenceNumber}
                                        </Text>

                                    </View>

                                    <View style={styles.typeBadge}>
                                        <Text style={styles.typeText}>
                                            {item.hiType}
                                        </Text>
                                    </View>

                                </TouchableOpacity>
                            );
                        }}
                    />
                </View>

                {linkStatus !== 'idle' && (
                    <View style={styles.linkStatusCard}>
                        <Text
                            style={[
                                styles.linkStatusText,
                                linkStatus === 'linked' && { color: '#16803C' },
                                linkStatus === 'failed' && { color: '#B42318' },
                            ]}
                        >
                            {linkStatusMessage}
                        </Text>
                    </View>
                )}

            </ScrollView>

            <TouchableOpacity
                style={{
                    height: 46,
                    width: '92%',
                    backgroundColor:
                        selectedIds.length === 0 && linkStatus !== 'pending'
                            ? '#ccc'
                            : ERP_COLOR_CODE.ERP_APP_COLOR,
                    borderRadius: 4,
                    justifyContent: 'center',
                    alignItems: 'center',
                    position: 'absolute',
                    bottom: 10,
                    marginLeft: 14,
                    flexDirection: 'row'
                }}
                activeOpacity={0.8}
                disabled={
                    isLoading ||
                    isCheckingLinkStatus ||
                    (selectedIds.length === 0 && linkStatus !== 'pending') ||
                    linkStatus === 'linked' ||
                    linkStatus === 'failed'
                }
                onPress={onLinkCareContext}
            >
                <MaterialIcons
                    name={linkStatus === 'pending' ? 'refresh' : 'link'}
                    size={22}
                    color="#FFF"
                />

                <Text style={styles.linkButtonText}>
                    {linkStatus === 'pending'
                        ? isCheckingLinkStatus
                            ? 'Checking Link Status...'
                            : 'Check Link Status'
                        : linkStatus === 'linked'
                            ? 'Care Context Linked'
                            : linkStatus === 'failed'
                                ? 'Failed - Generate New Token'
                                : 'Link Care Context'}
                </Text>
            </TouchableOpacity>
        </SafeAreaView>
    );
};

const detailRow = (
    title: string,
    value: string,
) => (
    <View style={styles.detailRow}>
        <Text style={styles.label}>
            {title}
        </Text>

        <Text style={styles.value}>
            {value}
        </Text>
    </View>
);

export default LinkCareContextScreen;

const PRIMARY = '#5B2EFF';

const styles = StyleSheet.create({

    container: {
        flex: 1,
        backgroundColor: '#F4F7FC',
    },

    header: {
        height: 60,
        backgroundColor: PRIMARY,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
    },

    headerTitle: {
        color: '#FFF',
        fontSize: 21,
        fontWeight: '700',
    },

    headerIcon: {
        color: '#FFF',
        fontSize: 24,
    },

    card: {
        backgroundColor: '#FFF',
        margin: 15,
        borderRadius: 18,
        padding: 10,
    },

    sectionTitle: {
        fontSize: 20,
        fontWeight: '700',
        color: PRIMARY,
        marginBottom: 18,
    },

    topRow: {
        flexDirection: 'row',
    },

    avatar: {
        width: 88,
        height: 88,
        borderRadius: 8,
        marginRight: 15,
    },

    nameRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 14
    },

    name: {
        fontSize: 24,
        fontWeight: '700',
        color: '#222',
        flex: 1,
    },

    kycBadge: {
        backgroundColor: '#E7F9EC',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 30,
    },

    kycText: {
        color: '#28A745',
        fontWeight: '700',
        fontSize: 13,
    },

    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderColor: '#ECECEC',
    },

    label: {
        color: '#666',
        fontSize: 15,
    },

    value: {
        color: '#222',
        fontWeight: '600',
        fontSize: 15,
        maxWidth: '55%',
        textAlign: 'right',
    },

    titleRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },

    smallText: {
        color: '#666',
        marginBottom: 18,
        fontSize: 14,
    },

    countBadge: {
        backgroundColor: '#ECE8FF',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },

    countText: {
        color: '#5B2EFF',
        fontWeight: '700',
    },

    recordCard: {
        borderRadius: 8,
        padding: 8,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: '#ccc',
        marginVertical: 4
    },

    checkbox: {
        width: 14,
        height: 14,
        borderRadius: 4,
        borderWidth: 2,
        borderColor: '#BBB',
        justifyContent: 'center',
        alignItems: 'center',
    },

    checkboxSelected: {
        backgroundColor: '#5B2EFF',
        borderColor: '#5B2EFF',
    },

    fileIcon: {
        width: 34,
        height: 34,
        borderRadius: 2,
        backgroundColor: '#F2EEFF',
        justifyContent: 'center',
        alignItems: 'center',
        marginHorizontal: 14,
    },

    recordTitle: {
        fontSize: 17,
        fontWeight: '700',
        color: '#222',
    },

    reference: {
        marginTop: 5,
        color: '#666',
        fontSize: 13,
    },

    typeBadge: {
        backgroundColor: '#EFE9FF',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
    },

    typeText: {
        color: '#5B2EFF',
        fontWeight: '700',
    },
    card: {
        backgroundColor: '#FFF',
        borderRadius: 8,
        padding: 16,
        marginHorizontal: 8,
        marginTop: 16,
    },

    cardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },

    cardTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: '#222',
        marginLeft: 10,
    },

    sectionDescription: {
        color: '#777',
        fontSize: 13,
        marginBottom: 14,
    },
    sandboxDataNotice: {
        color: '#8A4B08',
        backgroundColor: '#FFF4E5',
        borderRadius: 6,
        padding: 10,
        marginBottom: 12,
    },
    emptyCareContexts: {
        color: '#667085',
        paddingVertical: 12,
        textAlign: 'center',
    },
    linkStatusCard: {
        marginHorizontal: 15,
        marginBottom: 72,
        padding: 14,
        borderRadius: 8,
        backgroundColor: '#FFF',
    },
    linkStatusText: {
        color: '#6B4E00',
        fontSize: 14,
    },

    contextCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FAFAFA',
        borderRadius: 12,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#E6E6E6',
    },

    contextCardSelected: {
        borderColor: '#5B2EFF',
        backgroundColor: '#F4F0FF',
    },

    contextTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: '#222',
    },

    contextRef: {
        color: '#777',
        marginTop: 5,
        fontSize: 12,
    },

    contextType: {
        marginTop: 6,
        alignSelf: 'flex-start',
        backgroundColor: '#EEF4FF',
        color: '#2563EB',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
        fontWeight: '600',
        fontSize: 12,
    },

    linkButton: {
        height: 55,
        margin: 16,
        borderRadius: 14,
        backgroundColor: '#5B2EFF',
        justifyContent: 'center',
        alignItems: 'center',
        flexDirection: 'row',
    },

    linkButtonText: {
        color: '#FFF',
        fontWeight: '700',
        fontSize: 17,
        marginLeft: 10,
    },

    loadingContainer: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(255,255,255,.75)',
        justifyContent: 'center',
        alignItems: 'center',
    },

    loadingText: {
        marginTop: 12,
        fontWeight: '600',
        color: '#5B2EFF',
    },
});