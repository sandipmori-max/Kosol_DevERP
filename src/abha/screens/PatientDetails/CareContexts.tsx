
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';

import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { useAppDispatch, useAppSelector } from '../../../store/hooks';
import { getERPListDataThunk } from '../../../store/slices/auth/thunk';
import { ERP_COLOR_CODE } from '../../../utils/constants';

import {
  getERPField,
  matchesERPPatient,
  normalizeERPKey,
  parseERPListRows,
  type ERPRecord,
} from '../../utils/erpRecords';

import { getErrorMessage } from '../../utils/helpers';
import { showToast } from '../../utils/toast';
import {
  getNotifyLinkPayload,
  useNotifyLinkMutation,
} from '../../redux/api/notifyLinkApi';

type CareContextStatus = 'Linked' | 'Pending' | 'Failed';

type CareContext = {
  id: string;
  requestId: string;
  patientReference: string;
  referenceId: string;
  displayName: string;
  hiType: string;
  createdAt: string;
  linkedAt: string;
  status: CareContextStatus;
  errorMessage: string;
};

interface CareContextsProps {
  patientId?: string;
  abhaDetail: Array<{ field: string; text: string }>;
}

const STATUS_FILTERS = [
  { key: 'all', title: 'All' },
  { key: 'linked', title: 'Linked' },
  { key: 'pending', title: 'Pending' },
  { key: 'failed', title: 'Failed' },
];

const STATUS_CONFIG = {
  Linked: {
    background: '#E8F7EF',
    text: '#16834A',
    dot: '#22A568',
  },
  Pending: {
    background: '#FFF5E5',
    text: '#B7791F',
    dot: '#E9A23B',
  },
  Failed: {
    background: '#FDECEC',
    text: '#D14343',
    dot: '#E05252',
  },
};

const getStatus = (
  value: unknown,
  completedAt: unknown,
  errorMessage: unknown,
): CareContextStatus => {
  const status = String(value ?? '').trim().toUpperCase();

  if (['LINKED', 'SUCCESS', 'COMPLETED', 'GRANTED'].includes(status)) {
    return 'Linked';
  }

  if (['FAILED', 'ERROR', 'DENIED'].includes(status)) {
    return 'Failed';
  }

  if (status === 'A' || !status) {
    if (String(errorMessage ?? '').trim()) {
      return 'Failed';
    }

    if (String(completedAt ?? '').trim()) {
      return 'Linked';
    }
  }

  return 'Pending';
};

const parseContextPayload = (value: unknown): ERPRecord[] => {
  let parsed = value;

  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      throw new Error('A saved care-context record contains invalid JSON.');
    }
  }

  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed.flatMap((group): ERPRecord[] => {
    if (!group || typeof group !== 'object' || Array.isArray(group)) {
      return [];
    }

    const parent = group as ERPRecord;
    const children = getERPField(parent, ['carecontexts']);

    if (!Array.isArray(children)) {
      return [parent];
    }

    return children
      .filter(
        (child): child is ERPRecord =>
          Boolean(child) &&
          typeof child === 'object' &&
          !Array.isArray(child),
      )
      .map(child => ({
        ...child,
        hiType:
          getERPField(child, ['hiType']) ??
          getERPField(parent, ['hiType']),
      }));
  });
};

const dedupeLinkRequests = (rows: ERPRecord[]) => {
  const latest = new Map<
    string,
    { row: ERPRecord; updatedAt: number; index: number }
  >();

  const rowsWithoutId: ERPRecord[] = [];

  rows.forEach((row, index) => {
    const requestId = String(
      getERPField(row, ['requestid']) ?? '',
    ).trim();

    if (!requestId) {
      rowsWithoutId.push(row);
      return;
    }

    const updatedAt =
      Date.parse(
        String(
          getERPField(row, ['completedat']) ||
            getERPField(row, ['updatedat']) ||
            getERPField(row, ['linkedat']) ||
            getERPField(row, ['createdat']) ||
            '',
        ),
      ) || 0;

    const previous = latest.get(requestId);

    if (!previous || updatedAt >= previous.updatedAt) {
      latest.set(requestId, { row, updatedAt, index });
    }
  });

  return [
    ...rowsWithoutId,
    ...[...latest.values()]
      .sort((left, right) => left.index - right.index)
      .map(item => item.row),
  ];
};

const expandCareContexts = (rows: ERPRecord[]): CareContext[] =>
  dedupeLinkRequests(rows).flatMap((row, rowIndex) => {
    const requestId = String(
      getERPField(row, ['requestid']) ?? '',
    ).trim();

    const savedContexts = parseContextPayload(
      getERPField(row, ['carecontexts', 'contexts']),
    );

    const contextRecords =
      savedContexts.length > 0
        ? savedContexts
        : getERPField(row, [
              'referencenumber',
              'referenceid',
              'carecontextid',
            ])
          ? [row]
          : [];

    const completedAt = getERPField(row, ['completedat', 'linkedat']);
    const errorMessage = getERPField(row, ['errormessage', 'error']);
    const status = getStatus(
      getERPField(row, ['linkstatus']) ||
        getERPField(row, ['status']),
      completedAt,
      errorMessage,
    );

    return contextRecords.map((context, contextIndex) => {
      const referenceId = String(
        getERPField(context, [
          'referencenumber',
          'referenceid',
          'carecontextid',
        ]) ?? '',
      ).trim();

      const hiType = String(
        getERPField(context, ['hitype', 'type']) ??
          getERPField(row, ['hitype']) ??
          'Health record',
      );

      return {
        id: `${requestId || rowIndex}-${referenceId || contextIndex}`,
        requestId,
        patientReference: String(
          getERPField(row, ['patientreference']) ?? '',
        ).trim(),
        referenceId: referenceId || requestId || 'Care context',
        displayName: String(
          getERPField(context, [
            'display',
            'displayname',
            'name',
          ]) ??
            referenceId ??
            'Care context',
        ),
        hiType,
        createdAt: String(
          getERPField(row, ['createdat', 'requestedat']) ?? '',
        ),
        linkedAt: String(
          completedAt ?? '',
        ),
        status,
        errorMessage: String(errorMessage ?? ''),
      };
    });
  });

const formatDate = (value: string) => {
  if (!value) {
    return '-';
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toLocaleString();
};

// --------------------------------------------------
// MAIN COMPONENT
// --------------------------------------------------

const CareContexts: React.FC<CareContextsProps> = ({
  patientId,
  abhaDetail,
}) => {
  const dispatch = useAppDispatch();
  const selectedHipId = useAppSelector(state => state.abha.selectedXCMID);
  const [notifyLink, { isLoading: isNotifying }] = useNotifyLinkMutation();

  const [contexts, setContexts] = useState<CareContext[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedFilter, setSelectedFilter] = useState('all');

  // Only one card can remain expanded.
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const getProfileValue = useCallback(
    (fieldName: string) => {
      const normalized = normalizeERPKey(fieldName);

      return (
        abhaDetail.find(
          item => normalizeERPKey(item.field) === normalized,
        )?.text ?? ''
      ).trim();
    },
    [abhaDetail],
  );

  const address =
    getProfileValue('preferredabhaaddress') ||
    getProfileValue('abhaaddress');

  const abhaNumber = getProfileValue('abhanumber').replace(/\D/g, '');

  const patientReferences = [
    String(patientId ?? '').trim(),
    getProfileValue('patientabhaid'),
  ];

  const loadCareContexts = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setIsLoading(true);
      }

      setError(null);

      try {
        const response = await dispatch(
          getERPListDataThunk({
            page: 'LinkCareContextRequest',
            fromDate: '',
            toDate: '',
            param: '',
            branch: '',
          }),
        ).unwrap();

        const rows = parseERPListRows(
          response,
          'care context',
        ).filter(row =>
          matchesERPPatient(row, {
            address,
            abhaNumber,
            patientReferences,
          }),
        );

        setContexts(expandCareContexts(rows));
        setExpandedId(null);
      } catch (loadError) {
        const message = getErrorMessage(loadError);

        setError(message);

        showToast(
          'error',
          'Care Context List Failed',
          message,
        );
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [abhaNumber, address, dispatch, patientReferences.join('|')],
  );

  useEffect(() => {
    void loadCareContexts();
  }, [loadCareContexts]);

  const counts = useMemo(
    () => ({
      all: contexts.length,
      linked: contexts.filter(
        item => item.status === 'Linked',
      ).length,
      pending: contexts.filter(
        item => item.status === 'Pending',
      ).length,
      failed: contexts.filter(
        item => item.status === 'Failed',
      ).length,
    }),
    [contexts],
  );

  const visibleContexts = useMemo(
    () =>
      selectedFilter === 'all'
        ? contexts
        : contexts.filter(
            context =>
              context.status.toLowerCase() === selectedFilter,
          ),
    [contexts, selectedFilter],
  );

  const notifyLinkedContext = (context: CareContext) => {
    if (!address || !context.patientReference || !selectedHipId) {
      showToast(
        'error',
        'Cannot Notify ABDM',
        'The patient ABHA address, local patient reference, and selected HIP service are required.',
      );
      return;
    }

    if (!context.hiType || context.hiType === 'Health record') {
      showToast(
        'error',
        'Record Type Missing',
        'Set a valid ABDM health-information type for this care context before sending an update.',
      );
      return;
    }

    void notifyLink(
      getNotifyLinkPayload(
        address,
        context.patientReference,
        context.referenceId,
        context.hiType,
        String(selectedHipId),
      ),
    );
  };

  const toggleExpand = (id: string) => {
    setExpandedId(previous => previous === id ? null : id);
  };

  const renderItem = ({ item }: { item: CareContext }) => (
    <CareContextCard
      context={item}
      expanded={expandedId === item.id}
      onToggle={() => toggleExpand(item.id)}
      isNotifying={isNotifying}
      onNotify={() => notifyLinkedContext(item)}
    />
  );

  return (
    <View style={styles.container}>

      {/* SUMMARY */}
      <View style={styles.summaryContainer}>
        <SummaryItem
          value={counts.linked}
          label="Linked"
          type="linked"
        />

        <View style={styles.summaryDivider} />

        <SummaryItem
          value={counts.pending}
          label="Pending"
          type="pending"
        />

        <View style={styles.summaryDivider} />

        <SummaryItem
          value={counts.failed}
          label="Failed"
          type="failed"
        />
      </View>

      {/* HEADER */}
      <View style={styles.sectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>
            Care Context History
          </Text>

          <Text style={styles.sectionSubtitle}>
            Patient's linked health records
          </Text>
        </View>

        <Pressable
          disabled={isLoading || refreshing}
          onPress={() => void loadCareContexts(true)}
          style={styles.refreshButton}
        >
          {refreshing ? (
            <ActivityIndicator
              size="small"
              color={ERP_COLOR_CODE.ERP_APP_COLOR}
            />
          ) : (
            <Text style={styles.refreshIcon}>↻</Text>
          )}

          <Text style={styles.refreshText}>Refresh</Text>
        </Pressable>
      </View>

      {/* FILTERS */}
      <View style={styles.filterContainer}>
        {STATUS_FILTERS.map(filter => (
          <FilterChip
            key={filter.key}
            title={filter.title}
            count={counts[filter.key as keyof typeof counts]}
            active={selectedFilter === filter.key}
            onPress={() => {
              setSelectedFilter(filter.key);
              setExpandedId(null);
            }}
          />
        ))}
      </View>

      {/* CONTENT */}
      {isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator
            size="large"
            color={ERP_COLOR_CODE.ERP_APP_COLOR}
          />

          <Text style={styles.loadingText}>
            Loading care contexts...
          </Text>
        </View>
      ) : error && contexts.length === 0 ? (
        <View style={styles.centerState}>
          <Text style={styles.emptyTitle}>
            Unable to Load Records
          </Text>

          <Text style={styles.emptyDescription}>
            {error}
          </Text>

          <Pressable
            onPress={() => void loadCareContexts()}
            style={styles.primaryButton}
          >
            <Text style={styles.primaryButtonText}>
              Try Again
            </Text>
          </Pressable>
        </View>
      ) : visibleContexts.length === 0 ? (
        <EmptyState
          description={
            contexts.length === 0
              ? 'No saved care-context links were found for this patient.'
              : `No ${selectedFilter} care-context links were found for this patient.`
          }
        />
      ) : (
        <FlatList
          data={visibleContexts}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          refreshing={refreshing}
          onRefresh={() => void loadCareContexts(true)}
          ItemSeparatorComponent={() => (
            <View style={styles.separator} />
          )}
          contentContainerStyle={styles.listContent}
        />
      )}
    </View>
  );
};

// --------------------------------------------------
// CARE CONTEXT CARD
// --------------------------------------------------

interface CareContextCardProps {
  context: CareContext;
  expanded: boolean;
  isNotifying: boolean;
  onToggle: () => void;
  onNotify: () => void;
}

const CareContextCard: React.FC<CareContextCardProps> = ({
  context,
  expanded,
  isNotifying,
  onToggle,
  onNotify,
}) => {
  const config = STATUS_CONFIG[context.status];

  return (
    <View
      style={[
        styles.card,
        expanded && styles.expandedCard,
      ]}
    >

      {/* CARD HEADER */}
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={styles.cardPressable}
      >
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleContainer}>
            <View style={styles.contextIcon}>
              <Text style={styles.contextIconText}>▤</Text>
            </View>

            <View style={styles.titleSection}>
              <Text
                style={styles.referenceId}
                numberOfLines={1}
              >
                {context.referenceId}
              </Text>

              <Text
                style={styles.displayName}
                numberOfLines={2}
              >
                {context.displayName}
              </Text>
            </View>
          </View>

          <StatusBadge status={context.status} />
        </View>

        {/* QUICK INFORMATION */}
        <View style={styles.quickInfo}>
          <View style={styles.quickInfoItem}>
            <Text style={styles.quickInfoLabel}>
              RECORD TYPE
            </Text>

            <Text
              style={styles.quickInfoValue}
              numberOfLines={1}
            >
              {context.hiType}
            </Text>
          </View>

          <View style={styles.expandIndicator}>
            <Text style={styles.expandIndicatorText}>
              {expanded ? '−' : '+'}
            </Text>
          </View>
        </View>

        <View style={styles.expandHint}>
          <Text style={styles.expandHintText}>
            {expanded ? 'Show less' : 'View details & timeline'}
          </Text>

          <Text style={styles.expandArrow}>
            {expanded ? '⌃' : '⌄'}
          </Text>
        </View>
      </Pressable>

      {/* EXPANDED DETAILS */}
      {expanded && (
        <View style={styles.expandedContent}>

          {/* SECTION HEADING */}
          <View style={styles.expandedSectionHeader}>
            <View style={styles.sectionIcon}>
              <Text style={styles.sectionIconText}>▣</Text>
            </View>

            <View>
              <Text style={styles.expandedSectionTitle}>
                Care Context Details
              </Text>

              <Text style={styles.expandedSectionSubtitle}>
                ABDM health record information
              </Text>
            </View>
          </View>

          {/* DETAILS GRID */}
          <View style={styles.detailsGrid}>
            <InfoBox
              label="Reference ID"
              value={context.referenceId}
            />

            <InfoBox
              label="Request ID"
              value={context.requestId || '-'}
            />

            <InfoBox
              label="Health Information Type"
              value={context.hiType}
            />

            <InfoBox
              label="Record Name"
              value={context.displayName}
            />

            <InfoBox
              label="Current Status"
              value={context.status}
              valueColor={config.text}
            />
          </View>

          {/* TIMELINE */}
          <View style={styles.timelineHeader}>
            <View style={styles.timelineHeaderIcon}>
              <Text style={styles.timelineHeaderIconText}>
                ◷
              </Text>
            </View>

            <View>
              <Text style={styles.expandedSectionTitle}>
                Link Request Timeline
              </Text>

              <Text style={styles.expandedSectionSubtitle}>
                Request lifecycle and current progress
              </Text>
            </View>
          </View>

          <View style={styles.timelineContainer}>

            {/* STEP 1: REQUEST CREATED */}
            <TimelineItem
              title="Request Created"
              description="Care context link request was initiated."
              date={context.createdAt}
              state="completed"
              isLast={false}
            />

            {/* STEP 2: LINK STATUS */}
            {context.status === 'Linked' ? (
              <TimelineItem
                title="Care Context Linked"
                description="Care context link request completed successfully."
                date={context.linkedAt || ''}
                state="completed"
                isLast={true}
              />
            ) : context.status === 'Failed' ? (
              <TimelineItem
                title="Link Request Failed"
                description={
                  context.errorMessage ||
                  'The care context could not be linked.'
                }
                date={context.linkedAt || ''}
                state="failed"
                isLast={true}
              />
            ) : (
              <TimelineItem
                title="Awaiting Link Confirmation"
                description="The care context link request is awaiting completion."
                date=""
                state="pending"
                isLast={true}
              />
            )}
          </View>

          {/* CURRENT STATUS FOOTER */}
          <View
            style={[
              styles.statusFooter,
              { backgroundColor: config.background },
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: config.dot },
              ]}
            />

            <Text
              style={[
                styles.statusFooterText,
                { color: config.text },
              ]}
            >
              {context.status === 'Linked'
                ? 'Care context successfully linked'
                : context.status === 'Pending'
                  ? 'Waiting for link confirmation'
                  : 'Care context linking was unsuccessful'}
            </Text>
          </View>
          {context.status === 'Linked' && (
            <Pressable
                  accessibilityRole="button"
                  disabled={isNotifying}
                  onPress={onNotify}
                  style={{
                    alignItems: 'center',
                    backgroundColor: isNotifying ? '#98A2B3' : ERP_COLOR_CODE.ERP_APP_COLOR,
                    borderRadius: 8,
                    marginTop: 14,
                    paddingHorizontal: 16,
                    paddingVertical: 11,
                  }}
            >
                  <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
                    {isNotifying ? 'Sending update...' : 'Notify ABDM of record update'}
                  </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
};

// --------------------------------------------------
// INFORMATION BOX
// --------------------------------------------------

const InfoBox = ({
  label,
  value,
  valueColor,
}: {
  label: string;
  value: string;
  valueColor?: string;
}) => (
  <View style={styles.infoBox}>
    <Text style={styles.infoLabel}>{label}</Text>

    <Text
      style={[
        styles.infoValue,
        valueColor ? { color: valueColor } : undefined,
      ]}
    >
      {value}
    </Text>
  </View>
);

// --------------------------------------------------
// ABDM TIMELINE
// --------------------------------------------------

type TimelineState = 'completed' | 'pending' | 'failed';

const TimelineItem = ({
  title,
  description,
  date,
  state,
  isLast,
}: {
  title: string;
  description: string;
  date: string;
  state: TimelineState;
  isLast: boolean;
}) => {
  const color =
    state === 'completed'
      ? '#20A36A'
      : state === 'failed'
        ? '#DC5555'
        : '#D99A32';

  const background =
    state === 'completed'
      ? '#E6F6ED'
      : state === 'failed'
        ? '#FCEAEA'
        : '#FFF4DF';

  return (
    <View style={styles.timelineItem}>
      <View style={styles.timelineTrack}>
        <View
          style={[
            styles.timelineDot,
            {
              backgroundColor: background,
              borderColor: color,
            },
          ]}
        >
          <Text
            style={[
              styles.timelineDotText,
              { color },
            ]}
          >
            {state === 'completed'
              ? '✓'
              : state === 'failed'
                ? '!'
                : '•'}
          </Text>
        </View>

        {!isLast && (
          <View style={styles.timelineLine} />
        )}
      </View>

      <View
        style={[
          styles.timelineContent,
          !isLast && styles.timelineContentSpacing,
        ]}
      >
        <View style={styles.timelineTitleRow}>
          <Text style={styles.timelineTitle}>
            {title}
          </Text>

          <View
            style={[
              styles.timelineStateBadge,
              { backgroundColor: background },
            ]}
          >
            <Text
              style={[
                styles.timelineStateText,
                { color },
              ]}
            >
              {state === 'completed'
                ? 'Completed'
                : state === 'failed'
                  ? 'Failed'
                  : 'In Progress'}
            </Text>
          </View>
        </View>

        <Text style={styles.timelineDescription}>
          {description}
        </Text>

        {date ? (
          <Text style={styles.timelineDate}>
            ◷ {formatDate(date)}
          </Text>
        ) : null}
      </View>
    </View>
  );
};

// --------------------------------------------------
// STATUS BADGE
// --------------------------------------------------

const StatusBadge = ({
  status,
}: {
  status: CareContextStatus;
}) => {
  const config = STATUS_CONFIG[status];

  return (
    <View
      style={[
        styles.statusBadge,
        { backgroundColor: config.background },
      ]}
    >
      <View
        style={[
          styles.statusDot,
          { backgroundColor: config.dot },
        ]}
      />

      <Text
        style={[
          styles.statusText,
          { color: config.text },
        ]}
      >
        {status}
      </Text>
    </View>
  );
};

// --------------------------------------------------
// SUMMARY
// --------------------------------------------------

const SummaryItem = ({
  value,
  label,
  type,
}: {
  value: number;
  label: string;
  type: 'linked' | 'pending' | 'failed';
}) => {
  const color = {
    linked: '#16834A',
    pending: '#D28B27',
    failed: '#D14343',
  }[type];

  return (
    <View style={styles.summaryItem}>
      <View
        style={[
          styles.summaryIndicator,
          { backgroundColor: color },
        ]}
      />

      <Text
        style={[
          styles.summaryValue,
          { color },
        ]}
      >
        {value}
      </Text>

      <Text style={styles.summaryLabel}>
        {label}
      </Text>
    </View>
  );
};

// --------------------------------------------------
// FILTER CHIP
// --------------------------------------------------

const FilterChip = ({
  title,
  count,
  active,
  onPress,
}: {
  title: string;
  count: number;
  active: boolean;
  onPress: () => void;
}) => (
  <Pressable
    onPress={onPress}
    style={[
      styles.filterChip,
      active && styles.activeFilterChip,
    ]}
  >
    <Text
      style={[
        styles.filterText,
        active && styles.activeFilterText,
      ]}
    >
      {title}
    </Text>

    <View
      style={[
        styles.filterCount,
        active && styles.activeFilterCount,
      ]}
    >
      <Text
        style={[
          styles.filterCountText,
          active && styles.activeFilterCountText,
        ]}
      >
        {count}
      </Text>
    </View>
  </Pressable>
);

// --------------------------------------------------
// EMPTY STATE
// --------------------------------------------------

const EmptyState = ({
  description,
}: {
  description: string;
}) => (
  <View style={styles.centerState}>
    <View style={styles.emptyIcon}>
      <Text style={styles.emptyIconText}>▤</Text>
    </View>

    <Text style={styles.emptyTitle}>
      No Care Contexts Found
    </Text>

    <Text style={styles.emptyDescription}>
      {description}
    </Text>
  </View>
);

export default CareContexts;

// --------------------------------------------------
// STYLES
// --------------------------------------------------

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F7FB',
    paddingHorizontal: 14,
    paddingTop: 14,
  },

  // SUMMARY

  summaryContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingVertical: 18,
    paddingHorizontal: 8,
    marginBottom: 22,
    borderWidth: 1,
    borderColor: '#EEF0F4',
    elevation: 2,
    shadowColor: '#101828',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
  },

  summaryItem: {
    flex: 1,
    alignItems: 'center',
  },

  summaryIndicator: {
    width: 7,
    height: 7,
    borderRadius: 5,
    marginBottom: 7,
  },

  summaryValue: {
    fontSize: 23,
    fontWeight: '800',
  },

  summaryLabel: {
    color: '#7B8494',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },

  summaryDivider: {
    width: 1,
    height: 42,
    backgroundColor: '#EEF0F4',
  },

  // HEADER

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 15,
  },

  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#172033',
  },

  sectionSubtitle: {
    fontSize: 12,
    color: '#8791A2',
    marginTop: 4,
  },

  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E6EAF0',
    paddingHorizontal: 12,
    paddingVertical: 9,
  },

  refreshIcon: {
    fontSize: 19,
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    marginRight: 5,
    fontWeight: '700',
  },

  refreshText: {
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontSize: 12,
    fontWeight: '700',
  },

  // FILTERS

  filterContainer: {
    flexDirection: 'row',
    marginBottom: 16,
    gap: 8,
  },

  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E4E8EF',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 11,
    paddingVertical: 9,
    gap: 6,
  },

  activeFilterChip: {
    backgroundColor: ERP_COLOR_CODE.ERP_APP_COLOR,
    borderColor: ERP_COLOR_CODE.ERP_APP_COLOR,
  },

  filterText: {
    color: '#667085',
    fontSize: 12,
    fontWeight: '700',
  },

  activeFilterText: {
    color: '#FFFFFF',
  },

  filterCount: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: '#F0F2F6',
  },

  activeFilterCount: {
    backgroundColor: 'rgba(255,255,255,0.22)',
  },

  filterCountText: {
    color: '#667085',
    fontSize: 10,
    fontWeight: '800',
  },

  activeFilterCountText: {
    color: '#FFFFFF',
  },

  // LIST

  listContent: {
    paddingBottom: 24,
  },

  separator: {
    height: 12,
  },

  // CARD

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E9EDF3',
    padding: 15,
    elevation: 2,
    shadowColor: '#101828',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.035,
    shadowRadius: 7,
  },

  expandedCard: {
    borderColor: '#C9D8F5',
  },

  cardPressable: {},

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },

  cardTitleContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },

  contextIcon: {
    width: 45,
    height: 45,
    borderRadius: 13,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },

  contextIconText: {
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontSize: 24,
    fontWeight: '700',
  },

  titleSection: {
    flex: 1,
  },

  referenceId: {
    color: '#8A94A5',
    fontSize: 11,
    fontWeight: '600',
  },

  displayName: {
    color: '#172033',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 4,
  },

  // STATUS

  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
  },

  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 5,
    marginRight: 5,
  },

  statusText: {
    fontSize: 10,
    fontWeight: '800',
  },

  // QUICK INFO

  quickInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 15,
    backgroundColor: '#F7F9FC',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
  },

  quickInfoItem: {
    flex: 1,
  },

  quickInfoLabel: {
    color: '#929BAC',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },

  quickInfoValue: {
    color: '#344054',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
  },

  expandIndicator: {
    width: 29,
    height: 29,
    borderRadius: 9,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  expandIndicatorText: {
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontSize: 20,
    fontWeight: '600',
  },

  expandHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },

  expandHintText: {
    fontSize: 11,
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontWeight: '700',
  },

  expandArrow: {
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontSize: 15,
    marginLeft: 5,
    fontWeight: '800',
  },

  // EXPANDED DETAILS

  expandedContent: {
    borderTopWidth: 1,
    borderTopColor: '#E9EDF3',
    marginTop: 15,
    paddingTop: 17,
  },

  expandedSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },

  sectionIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },

  sectionIconText: {
    fontSize: 16,
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
  },

  expandedSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#172033',
  },

  expandedSectionSubtitle: {
    fontSize: 10,
    color: '#98A1B1',
    marginTop: 3,
  },

  // DETAILS GRID

  detailsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
    marginBottom: 22,
  },

  infoBox: {
    width: '48%',
    flexGrow: 1,
    minHeight: 65,
    backgroundColor: '#F7F9FC',
    borderWidth: 1,
    borderColor: '#EDF0F5',
    borderRadius: 10,
    padding: 10,
    justifyContent: 'center',
  },

  infoLabel: {
    fontSize: 9,
    color: '#8A94A5',
    fontWeight: '700',
  },

  infoValue: {
    fontSize: 11,
    color: '#344054',
    fontWeight: '700',
    marginTop: 5,
  },

  // TIMELINE

  timelineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 17,
  },

  timelineHeaderIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },

  timelineHeaderIconText: {
    fontSize: 19,
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
  },

  timelineContainer: {
    paddingLeft: 3,
    marginBottom: 14,
  },

  timelineItem: {
    flexDirection: 'row',
    minHeight: 83,
  },

  timelineTrack: {
    width: 29,
    alignItems: 'center',
  },

  timelineDot: {
    width: 25,
    height: 25,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },

  timelineDotText: {
    fontSize: 13,
    fontWeight: '900',
  },

  timelineLine: {
    position: 'absolute',
    top: 25,
    bottom: -2,
    width: 2,
    backgroundColor: '#E5EAF1',
  },

  timelineContent: {
    flex: 1,
    paddingLeft: 11,
    paddingBottom: 12,
  },

  timelineContentSpacing: {
    marginBottom: 3,
  },

  timelineTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 5,
  },

  timelineTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#344054',
    flex: 1,
  },

  timelineStateBadge: {
    borderRadius: 5,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },

  timelineStateText: {
    fontSize: 9,
    fontWeight: '800',
  },

  timelineDescription: {
    color: '#7B8494',
    fontSize: 10,
    lineHeight: 16,
    marginTop: 5,
  },

  timelineDate: {
    color: '#929BAC',
    fontSize: 10,
    marginTop: 5,
  },

  // STATUS FOOTER

  statusFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 9,
  },

  statusFooterText: {
    fontSize: 11,
    fontWeight: '700',
    flex: 1,
  },

  // EMPTY / LOADING

  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 25,
    paddingBottom: 40,
  },

  loadingText: {
    color: '#7B8494',
    fontSize: 13,
    marginTop: 12,
  },

  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },

  emptyIconText: {
    fontSize: 31,
    color: ERP_COLOR_CODE.ERP_APP_COLOR,
    fontWeight: '700',
  },

  emptyTitle: {
    fontSize: 16,
    color: '#172033',
    fontWeight: '800',
    marginTop: 17,
    textAlign: 'center',
  },

  emptyDescription: {
    color: '#8791A2',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 8,
    textAlign: 'center',
  },

  primaryButton: {
    backgroundColor: ERP_COLOR_CODE.ERP_APP_COLOR,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
    marginTop: 18,
  },

  primaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
