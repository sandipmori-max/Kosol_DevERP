import AVFoundation
import Foundation
import React
import Speech

@objc(VoiceRecorderModule)
class VoiceRecorderModule: NSObject {
    private var audioRecorder: AVAudioRecorder?
    private var speechRecognitionTask: SFSpeechRecognitionTask?
    private var speechRecognitionTimeout: DispatchWorkItem?
    private var speechRecognitionAuthorized = false

    @objc
    func startRecording(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            self?.speechRecognitionAuthorized = status == .authorized

            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                guard granted else {
                    reject("E_MIC_PERMISSION", "Microphone permission was denied.", nil)
                    return
                }

                DispatchQueue.main.async {
                    do {
                        let session = AVAudioSession.sharedInstance()
                        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
                        try session.setActive(true)

                        let fileName = "voice_\(Int(Date().timeIntervalSince1970 * 1000)).m4a"
                        let fileURL = FileManager.default.temporaryDirectory.appendingPathComponent(fileName)
                        let settings: [String: Any] = [
                            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
                            AVSampleRateKey: 44_100,
                            AVNumberOfChannelsKey: 1,
                            AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
                        ]
                        let recorder = try AVAudioRecorder(url: fileURL, settings: settings)
                        recorder.prepareToRecord()
                        guard recorder.record() else {
                            reject("E_RECORDING_START", "Unable to start audio recording.", nil)
                            return
                        }

                        self?.audioRecorder = recorder
                        resolve(nil)
                    } catch {
                        reject("E_RECORDING_START", "Unable to start audio recording.", error)
                    }
                }
            }
        }
    }

    @objc
    func stopRecording(
        _ resolve: @escaping RCTPromiseResolveBlock,
        rejecter reject: @escaping RCTPromiseRejectBlock
    ) {
        guard let recorder = audioRecorder else {
            reject("E_NOT_RECORDING", "There is no active recording.", nil)
            return
        }

        let fileURL = recorder.url
        recorder.stop()
        audioRecorder = nil

        do {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            guard FileManager.default.fileExists(atPath: fileURL.path),
                  let attributes = try? FileManager.default.attributesOfItem(atPath: fileURL.path),
                  let fileSize = attributes[.size] as? NSNumber,
                  fileSize.intValue > 0 else {
                reject("E_EMPTY_RECORDING", "The audio recording is empty.", nil)
                return
            }
            guard speechRecognitionAuthorized else {
                resolve([
                    "path": fileURL.path,
                    "transcript": "",
                    "transcriptionError": "Speech recognition permission was denied.",
                ])
                return
            }
            transcribe(fileURL, resolve: resolve)
        } catch {
            reject("E_RECORDING_STOP", "Unable to finish audio recording.", error)
        }
    }

    private func transcribe(
        _ fileURL: URL,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current),
              recognizer.isAvailable else {
            resolve([
                "path": fileURL.path,
                "transcript": "",
                "transcriptionError": "Speech recognition is unavailable for the device language.",
            ])
            return
        }

        let request = SFSpeechURLRecognitionRequest(url: fileURL)
        request.shouldReportPartialResults = false
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition

        let timeout = DispatchWorkItem { [weak self] in
            guard let self, self.speechRecognitionTask != nil else { return }
            self.speechRecognitionTask?.cancel()
            self.finishTranscription(
                path: fileURL.path,
                transcript: "",
                error: "Speech recognition timed out.",
                resolve: resolve
            )
        }
        speechRecognitionTimeout = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 30, execute: timeout)

        speechRecognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            DispatchQueue.main.async {
                guard let self else { return }
                if let error {
                    self.finishTranscription(
                        path: fileURL.path,
                        transcript: result?.bestTranscription.formattedString ?? "",
                        error: error.localizedDescription,
                        resolve: resolve
                    )
                } else if let result, result.isFinal {
                    self.finishTranscription(
                        path: fileURL.path,
                        transcript: result.bestTranscription.formattedString,
                        error: nil,
                        resolve: resolve
                    )
                }
            }
        }
    }

    private func finishTranscription(
        path: String,
        transcript: String,
        error: String?,
        resolve: @escaping RCTPromiseResolveBlock
    ) {
        guard speechRecognitionTask != nil else { return }
        speechRecognitionTimeout?.cancel()
        speechRecognitionTimeout = nil
        speechRecognitionTask = nil

        var result: [String: String] = [
            "path": path,
            "transcript": transcript,
        ]
        if let error {
            result["transcriptionError"] = error
        }
        resolve(result)
    }

    @objc
    static func requiresMainQueueSetup() -> Bool {
        true
    }
}
