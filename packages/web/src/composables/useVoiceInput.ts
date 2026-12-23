import { ref } from 'vue';

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function useVoiceInput(onTranscript: (text: string) => void) {
  const isListening = ref(false);
  const voiceError = ref('');

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
      : null;

  const isSupported = Boolean(SpeechRecognitionCtor);
  let recognition: SpeechRecognitionLike | null = null;

  function toggleListening() {
    voiceError.value = '';
    if (!SpeechRecognitionCtor) {
      voiceError.value = '当前环境不支持原生语音听写';
      return;
    }

    if (isListening.value && recognition) {
      recognition.stop();
      isListening.value = false;
      return;
    }

    try {
      const rec = new (SpeechRecognitionCtor as new () => SpeechRecognitionLike)();
      rec.lang = 'zh-CN';
      rec.continuous = true;
      rec.interimResults = false;

      rec.onresult = (event) => {
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          if (event.results[i].isFinal) {
            finalText += event.results[i][0].transcript;
          }
        }
        if (finalText.trim()) {
          onTranscript(finalText.trim());
        }
      };

      rec.onerror = (e) => {
        voiceError.value = `语音识别中断：${e.error}`;
        isListening.value = false;
      };

      rec.onend = () => {
        isListening.value = false;
      };

      recognition = rec;
      rec.start();
      isListening.value = true;
    } catch (err) {
      voiceError.value = err instanceof Error ? err.message : String(err);
      isListening.value = false;
    }
  }

  return {
    isSupported,
    isListening,
    voiceError,
    toggleListening,
  };
}
