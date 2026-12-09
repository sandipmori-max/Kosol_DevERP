import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import MaterialIcons from "@react-native-vector-icons/material-icons";
import DeviceInfo from "react-native-device-info";
import {
  addSpeechEndListener,
  addSpeechErrorListener,
  addSpeechResultListener,
  isAvailable,
  requestPermissions,
  start,
  stop,
  type SpeechError,
} from "@dbkable/react-native-speech-to-text";
import { ERP_COLOR_CODE } from "../../../../utils/constants";
import { useAppSelector } from "../../../../store/hooks";
import { getCurrentLanguage } from "../../../../i18n";
import LableInfo from "./LableInfo";

const MAX_DURATION_MS = 20000;

const getSpeechLocale = () => {
  switch (getCurrentLanguage().split("-")[0]) {
    case "hi":
      return "hi-IN";
    case "gu":
      return "gu-IN";
    default:
      return "en-US";
  }
};

interface VoiceRecorderProps {
  item: any;
  transcriptionField: string;
  transcriptValue?: unknown;
  handleAttachment: (attachment: string, field: string) => void;
}

export default function VoiceRecorder({
  item,
  transcriptionField,
  transcriptValue,
  handleAttachment,
}: VoiceRecorderProps) {
  const { height, width } = useWindowDimensions();
  const isLandscape = width > height;
  const isIpad =
    (Platform.OS === "ios" && Platform.isPad) ||
    DeviceInfo.isTablet() ||
    Platform.isTV;
  const theme = useAppSelector((state) => state?.theme.mode);

  const [showRecorder, setShowRecorder] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recordTime, setRecordTime] = useState(0);
  const [transcript, setTranscript] = useState("");
  const hasTranscript = Boolean(transcriptValue);
  const recordingRef = useRef(false);
  const finishingRef = useRef(false);
  const transcriptRef = useRef("");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordingStartedAtRef = useRef<number | null>(null);

  const closeRecorder = useCallback(() => {
    setShowRecorder(false);
  }, []);

  const clearRecordingTimers = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    recordingStartedAtRef.current = null;
  }, []);

  const saveTranscript = useCallback(() => {
    const recognizedText = transcriptRef.current.trim();
    if (!recognizedText) {
      Alert.alert("No Speech Detected", "No words were recognized. Try again.");
      return;
    }

    handleAttachment(recognizedText, transcriptionField);
    Alert.alert("Text Saved", "Speech was transcribed and saved as text.");
    closeRecorder();
  }, [closeRecorder, handleAttachment, transcriptionField]);

  const saveTranscriptRef = useRef(saveTranscript);

  useEffect(() => {
    saveTranscriptRef.current = saveTranscript;
  }, [saveTranscript]);

  const stopRecording = useCallback(async () => {
    if (!recordingRef.current || finishingRef.current) return;

    recordingRef.current = false;
    finishingRef.current = true;
    setIsRecording(false);
    setLoading(true);
    clearRecordingTimers();

    try {
      await stop();
      saveTranscript();
    } catch (error) {
      console.error("Unable to stop speech recognition:", error);
      Alert.alert("Error", "Unable to finish speech recognition.");
    } finally {
      finishingRef.current = false;
      setLoading(false);
    }
  }, [clearRecordingTimers, saveTranscript]);

  const startRecording = useCallback(async () => {
    if (recordingRef.current || loading) return;

    try {
      const available = await isAvailable();
      if (!available) {
        Alert.alert("Unavailable", "Speech recognition is not available.");
        return;
      }

      const hasPermission = await requestPermissions({
        title: "Microphone Permission",
        message: "Microphone access is required to convert speech to text.",
        buttonNegative: "Cancel",
        buttonPositive: "OK",
      });
      if (!hasPermission) {
        Alert.alert(
          "Permission Required",
          "Microphone and speech recognition permissions are required."
        );
        return;
      }

      transcriptRef.current = "";
      setTranscript("");
      setRecordTime(0);
      recordingRef.current = true;
      setIsRecording(true);
      await start({ language: getSpeechLocale(), continuous: true });
      if (!recordingRef.current) return;

      recordingStartedAtRef.current = Date.now();
      intervalRef.current = setInterval(() => {
        const startedAt = recordingStartedAtRef.current;
        if (startedAt !== null) {
          setRecordTime(Math.floor((Date.now() - startedAt) / 1000));
        }
      }, 250);
      timeoutRef.current = setTimeout(() => {
        void stopRecording();
      }, MAX_DURATION_MS);
    } catch (error) {
      recordingRef.current = false;
      clearRecordingTimers();
      setIsRecording(false);
      console.error("Unable to start speech recognition:", error);
      Alert.alert("Error", "Unable to start speech recognition.");
    }
  }, [clearRecordingTimers, loading, stopRecording]);

  useEffect(() => {
    const resultListener = addSpeechResultListener((result) => {
      if (!recordingRef.current && !finishingRef.current) return;
      transcriptRef.current = result.transcript;
      setTranscript(result.transcript);
    });

    const errorListener = addSpeechErrorListener((error: SpeechError) => {
      if (!recordingRef.current || finishingRef.current) return;
      recordingRef.current = false;
      clearRecordingTimers();
      setIsRecording(false);
      console.error("Speech recognition failed:", error);
      Alert.alert("Speech Recognition Error", error.message);
    });

    const endListener = addSpeechEndListener(() => {
      if (!recordingRef.current && !finishingRef.current) return;
      recordingRef.current = false;
      clearRecordingTimers();
      setIsRecording(false);
      if (!finishingRef.current) saveTranscriptRef.current();
    });

    return () => {
      resultListener.remove();
      errorListener.remove();
      endListener.remove();
      clearRecordingTimers();
      if (recordingRef.current) {
        recordingRef.current = false;
        void stop().catch((error) => {
          console.error("Unable to stop speech recognition on unmount:", error);
        });
      }
    };
  }, [clearRecordingTimers]);

  useEffect(() => {
    if (!showRecorder) return;

    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (recordingRef.current) {
        void stopRecording();
      } else {
        closeRecorder();
      }
      return true;
    });

    return () => handler.remove();
  }, [closeRecorder, showRecorder, stopRecording]);

  const formatTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60)
      .toString()
      .padStart(2, "0");
    const remainingSeconds = (seconds % 60).toString().padStart(2, "0");
    return `${minutes}:${remainingSeconds}`;
  };

  if (!showRecorder) {
    return (
      <View>
        <LableInfo item={item} theme={theme} />
        <TouchableOpacity
          style={[
            styles.squareCard,
            {
              width: !isLandscape && isIpad ? "50%" : "100%",
              borderColor:
                theme === "dark"
                  ? "#fff"
                  : hasTranscript
                  ? "#4caf50"
                  : ERP_COLOR_CODE.ERP_APP_COLOR,
              backgroundColor:
                theme === "dark"
                  ? "#000"
                  : hasTranscript
                  ? "#f0fff4"
                  : "#f8f9ff",
            },
          ]}
          onPress={() => setShowRecorder(true)}
        >
          <MaterialIcons
            name={hasTranscript ? "check-circle" : "mic"}
            size={40}
            color={hasTranscript ? "#4caf50" : ERP_COLOR_CODE.ERP_APP_COLOR}
          />
          <Text
            style={[
              styles.squareCardText,
              { color: theme === "dark" ? "#fff" : "#222" },
            ]}
          >
            {hasTranscript ? "Voice text saved" : `Tap to speak ${item?.title}`}
          </Text>
          {hasTranscript ? (
            <Text
              style={[
                styles.attachedHint,
                { color: theme === "dark" ? "#ccc" : "#555" },
              ]}
            >
              Tap to add new text
            </Text>
          ) : null}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <Modal
      visible={showRecorder}
      animationType="slide"
      presentationStyle="fullScreen"
      supportedOrientations={["portrait", "landscape"]}
      onRequestClose={() => {
        if (recordingRef.current) {
          void stopRecording();
        } else {
          closeRecorder();
        }
      }}
    >
      <SafeAreaView style={styles.fullScreen}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Speech to text</Text>
          <TouchableOpacity
            style={styles.closeBtn}
            onPress={() => {
              if (recordingRef.current) {
                void stopRecording();
              } else {
                closeRecorder();
              }
            }}
            disabled={loading}
          >
            <MaterialIcons name="close" size={28} color="#fff" />
          </TouchableOpacity>
        </View>

        <View style={styles.center}>
          <MaterialIcons
            name={isRecording ? "graphic-eq" : "mic-none"}
            size={72}
            color={isRecording ? "red" : "#fff"}
          />
          {isRecording && (
            <View style={styles.timerContainer}>
              <View style={styles.redDot} />
              <Text style={styles.timerText}>{formatTime(recordTime)}</Text>
            </View>
          )}
          {transcript ? (
            <Text style={styles.transcriptText}>{transcript}</Text>
          ) : null}
        </View>

        <View style={styles.bottomPanel}>
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#fff" />
              <Text style={styles.bottomText}>Saving text...</Text>
            </View>
          ) : isRecording ? (
            <TouchableOpacity
              style={styles.stopBtn}
              onPress={() => void stopRecording()}
            >
              <MaterialIcons name="stop" size={32} color="#fff" />
              <Text style={styles.bottomText}>Stop & Save Text</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.recordBtn}
              onPress={() => void startRecording()}
            >
              <MaterialIcons name="fiber-manual-record" size={36} color="red" />
              <Text style={styles.bottomText}>Start Speaking</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  squareCard: {
    width: "100%",
    aspectRatio: 2.8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderStyle: "dashed",
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  squareCardText: {
    marginTop: 10,
  },
  attachedHint: {
    marginTop: 4,
    fontSize: 12,
  },
  transcriptText: {
    color: "#fff",
    fontSize: 18,
    lineHeight: 26,
    marginHorizontal: 24,
    marginTop: 24,
    textAlign: "center",
  },
  fullScreen: {
    flex: 1,
    backgroundColor: "#000",
  },
  header: {
    width: "100%",
    paddingVertical: 14,
    paddingHorizontal: 18,
    backgroundColor: "#000",
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerTitle: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
  },
  closeBtn: {
    padding: 6,
  },
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  timerContainer: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    marginTop: 20,
  },
  redDot: {
    width: 10,
    height: 10,
    backgroundColor: "red",
    borderRadius: 10,
    marginRight: 8,
  },
  timerText: {
    color: "#fff",
    fontSize: 20,
    fontWeight: "600",
  },
  bottomPanel: {
    width: "100%",
    paddingVertical: 22,
    alignItems: "center",
    backgroundColor: "#000",
  },
  bottomText: {
    color: "#fff",
    marginTop: 6,
    fontSize: 16,
  },
  recordBtn: {
    alignItems: "center",
  },
  stopBtn: {
    alignItems: "center",
  },
  loadingContainer: {
    alignItems: "center",
  },
});
