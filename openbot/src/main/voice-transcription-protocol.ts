export type VoiceTranscriptionEngine =
  | "nemo-transducer"
  | "whisper"
  | "cohere-transcribe"
  | "qwen3-asr"
  | "sense-voice"
  | "zipformer-transducer";

export interface VoiceTranscriptionRequest {
  id: number;
  addonPath: string;
  modelDirectory: string;
  engine: VoiceTranscriptionEngine;
  language: string;
  leadingSilenceSamples: number;
  numThreads: number;
  sessionConfig: string;
  speechDetector: string;
  pcm: Uint8Array;
  spoken?: SpokenLanguages;
}

/** X-RAY: several languages are spoken here. The host finds out which one it was and takes the model that knows it. */
export interface SpokenLanguages {
  /** folder of the small model that hears which language it is */
  finder: string;
  languages: string[];
  /** folder of the large model for what the quick one does not know; empty while it is not there */
  wide: string;
  /** only the quick model, because the person is still speaking */
  quick: boolean;
}

export interface VoiceSpeechCheckRequest {
  id: number;
  addonPath: string;
  speechDetector: string;
  pcm: Uint8Array;
}

type VoiceHostRequest = VoiceTranscriptionRequest | VoiceSpeechCheckRequest;

export type VoiceTranscriptionFailure =
  | "runtime-unavailable"
  | "model-load-failed"
  | "inference-failed"
  | "not-understood";

export type VoiceTranscriptionResponse =
  | { id: number; text: string; also?: string; unsure?: boolean }
  | { id: number; speech: boolean }
  | { id: number; error: VoiceTranscriptionFailure; detail?: string };

export interface VoiceTranscriptionHostProcess {
  send(request: VoiceHostRequest): void;
  onResponse(listener: (response: VoiceTranscriptionResponse) => void): void;
  onExit(listener: () => void): void;
  kill(): void;
}
