package com.kosol.voicerecorder

import android.content.Intent
import android.media.MediaRecorder
import android.os.Bundle
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File

class VoiceRecorderModule(
    private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {
    private var recorder: MediaRecorder? = null
    private var outputFile: File? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val transcriptSegments = mutableListOf<String>()
    private var speechRecognizer: SpeechRecognizer? = null
    private var pendingStopPromise: Promise? = null
    private var pendingStopFile: File? = null
    @Volatile private var recordingActive = false
    @Volatile private var speechRecognitionFailure: String? = null
    private val stopTimeout = Runnable { completePendingStop() }

    override fun getName() = "VoiceRecorder"

    @ReactMethod
    fun startRecording(promise: Promise) {
        if (recorder != null) {
            promise.reject("E_ALREADY_RECORDING", "A recording is already in progress.")
            return
        }

        val file = File(reactContext.cacheDir, "voice_${System.currentTimeMillis()}.m4a")
        val newRecorder =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(reactContext)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }

        try {
            newRecorder.setAudioSource(MediaRecorder.AudioSource.MIC)
            newRecorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            newRecorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            newRecorder.setAudioEncodingBitRate(128_000)
            newRecorder.setAudioSamplingRate(44_100)
            newRecorder.setOutputFile(file.absolutePath)
            newRecorder.prepare()
            newRecorder.start()
            recorder = newRecorder
            outputFile = file
            recordingActive = true
            transcriptSegments.clear()
            speechRecognitionFailure = null
            mainHandler.post(::startSpeechRecognition)
            promise.resolve(null)
        } catch (error: Exception) {
            newRecorder.release()
            file.delete()
            recordingActive = false
            promise.reject("E_RECORDING_START", "Unable to start audio recording.", error)
        }
    }

    @ReactMethod
    fun stopRecording(promise: Promise) {
        val activeRecorder = recorder
        val file = outputFile
        if (activeRecorder == null || file == null) {
            promise.reject("E_NOT_RECORDING", "There is no active recording.")
            return
        }

        recorder = null
        outputFile = null
        recordingActive = false
        val stopError = try {
            activeRecorder.stop()
            null
        } catch (error: RuntimeException) {
            error
        } finally {
            activeRecorder.release()
        }

        if (stopError != null) {
            file.delete()
            cancelSpeechRecognition()
            promise.reject("E_RECORDING_STOP", "Unable to finish audio recording.", stopError)
            return
        }
        if (!file.exists() || file.length() == 0L) {
            file.delete()
            cancelSpeechRecognition()
            promise.reject("E_EMPTY_RECORDING", "The audio recording is empty.")
            return
        }

        pendingStopFile = file
        pendingStopPromise = promise
        mainHandler.post {
            val activeRecognizer = speechRecognizer
            if (activeRecognizer == null) {
                completePendingStop()
                return@post
            }

            mainHandler.postDelayed(stopTimeout, 5_000)
            try {
                activeRecognizer.stopListening()
            } catch (error: RuntimeException) {
                speechRecognitionFailure = "Speech recognition could not finish."
                Log.e("VoiceRecorder", "Unable to stop speech recognition.", error)
                completePendingStop()
            }
        }
    }

    private fun startSpeechRecognition() {
        if (!recordingActive || speechRecognizer != null) return
        if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
            speechRecognitionFailure = "Speech recognition is unavailable on this device."
            return
        }

        try {
            speechRecognizer =
                if (
                    Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    SpeechRecognizer.isOnDeviceRecognitionAvailable(reactContext)
                ) {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(reactContext)
                } else {
                    SpeechRecognizer.createSpeechRecognizer(reactContext)
                }
            speechRecognizer?.setRecognitionListener(recognitionListener)
            startRecognitionSession()
        } catch (error: RuntimeException) {
            speechRecognitionFailure = "Speech recognition could not be started."
            Log.e("VoiceRecorder", "Unable to start speech recognition.", error)
            destroySpeechRecognizer()
        }
    }

    private val recognitionListener =
        object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(rmsdB: Float) = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onPartialResults(partialResults: Bundle?) = Unit
            override fun onEvent(eventType: Int, params: Bundle?) = Unit

            override fun onResults(results: Bundle?) {
                val recognizedText =
                    results
                        ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        ?.firstOrNull()
                        ?.trim()
                if (!recognizedText.isNullOrEmpty()) appendTranscript(recognizedText)

                if (recordingActive) {
                    mainHandler.postDelayed(::startRecognitionSession, 250)
                } else {
                    completePendingStop()
                }
            }

            override fun onError(error: Int) {
                if (
                    recordingActive &&
                    error in setOf(
                        SpeechRecognizer.ERROR_NO_MATCH,
                        SpeechRecognizer.ERROR_SPEECH_TIMEOUT,
                        SpeechRecognizer.ERROR_RECOGNIZER_BUSY,
                    )
                ) {
                    mainHandler.postDelayed(::startRecognitionSession, 500)
                } else if (recordingActive) {
                    speechRecognitionFailure = speechErrorMessage(error)
                    destroySpeechRecognizer()
                } else {
                    speechRecognitionFailure = speechErrorMessage(error)
                    completePendingStop()
                }
            }
        }

    private fun speechErrorMessage(error: Int): String =
        when (error) {
            SpeechRecognizer.ERROR_AUDIO ->
                "The speech service could not access the microphone."
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                "Microphone permission is required for speech recognition."
            SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
            SpeechRecognizer.ERROR_SERVER ->
                "The device speech service could not complete recognition. Check its network or offline language settings."
            SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                "No words were recognized. Check the spoken language and install its offline speech model."
            SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
                "The device speech service is busy. Try recording again."
            SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,
            SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
                "The device speech service does not support the current language."
            else -> "Speech recognition failed (error $error)."
        }

    private fun startRecognitionSession() {
        val activeRecognizer = speechRecognizer ?: return
        if (!recordingActive) return

        val intent =
            Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
        try {
            activeRecognizer.startListening(intent)
        } catch (error: RuntimeException) {
            speechRecognitionFailure = "Speech recognition stopped unexpectedly."
            Log.e("VoiceRecorder", "Unable to listen for speech.", error)
            destroySpeechRecognizer()
        }
    }

    private fun appendTranscript(text: String) {
        val normalizedText = text.replace(Regex("\\s+"), " ").trim()
        val previousText = transcriptSegments.lastOrNull()
        when {
            previousText == null -> transcriptSegments.add(normalizedText)
            normalizedText.startsWith(previousText, ignoreCase = true) ->
                transcriptSegments[transcriptSegments.lastIndex] = normalizedText
            previousText.startsWith(normalizedText, ignoreCase = true) -> Unit
            else -> transcriptSegments.add(normalizedText)
        }
    }

    private fun completePendingStop() {
        val promise = pendingStopPromise ?: return
        val file = pendingStopFile ?: return
        mainHandler.removeCallbacks(stopTimeout)
        destroySpeechRecognizer()
        pendingStopPromise = null
        pendingStopFile = null

        val transcript = transcriptSegments.joinToString(" ").trim()
        val result = Arguments.createMap().apply {
            putString("path", file.absolutePath)
            putString("transcript", transcript)
            val transcriptionError =
                speechRecognitionFailure
                    ?: if (transcript.isEmpty()) {
                        "No words were recognized. Check the spoken language and device speech service."
                    } else {
                        null
                    }
            transcriptionError?.let { putString("transcriptionError", it) }
        }
        promise.resolve(result)
    }

    private fun destroySpeechRecognizer() {
        val activeRecognizer = speechRecognizer ?: return
        speechRecognizer = null
        try {
            activeRecognizer.cancel()
        } catch (error: RuntimeException) {
            Log.e("VoiceRecorder", "Unable to cancel speech recognition.", error)
        } finally {
            activeRecognizer.destroy()
        }
    }

    private fun cancelSpeechRecognition() {
        mainHandler.post {
            mainHandler.removeCallbacks(stopTimeout)
            destroySpeechRecognizer()
        }
    }

    override fun invalidate() {
        val abandonedFile = outputFile
        recordingActive = false
        cancelSpeechRecognition()
        recorder?.let { activeRecorder ->
            try {
                activeRecorder.stop()
            } catch (error: RuntimeException) {
                Log.e("VoiceRecorder", "Unable to finalize recording during invalidation.", error)
            } finally {
                activeRecorder.release()
            }
        }
        recorder = null
        outputFile = null
        abandonedFile?.delete()
        super.invalidate()
    }
}
