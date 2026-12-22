import { useCallback, useEffect, useRef, useState } from 'react';

// мінімальні типи для web speech api (включно з webkit-префіксом)
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export interface UseVoiceInputOptions {
  onTranscriptFinal: (text: string) => void;
}

// хук для голосового вводу українською через web speech api
export function useVoiceInput({ onTranscriptFinal }: UseVoiceInputOptions) {
  const [isListening, setIsListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onFinalRef = useRef(onTranscriptFinal);
  onFinalRef.current = onTranscriptFinal;

  const isSupported = getSpeechRecognitionCtor() !== null;

  const stop = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ігноруємо, якщо сесія вже завершена
    }
    setIsListening(false);
  }, []);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError('Голосовий ввід не підтримується цим браузером');
      return;
    }

    setError(null);
    setInterimText('');

    try {
      recognitionRef.current?.abort();
    } catch {
      // ігноруємо скидання попереднього запису
    }

    const recognition = new Ctor();
    recognition.lang = 'uk-UA';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let finalBuffer = '';

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript ?? '';
        if (event.results[i].isFinal) {
          finalBuffer += ` ${chunk}`;
        } else {
          interim += chunk;
        }
      }
      setInterimText((finalBuffer + ' ' + interim).trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setError('Доступ до мікрофона заборонено');
      } else if (event.error === 'no-speech') {
        setError('Мовлення не розпізнано — спробуйте ще раз');
      } else if (event.error !== 'aborted') {
        setError('Помилка розпізнавання голосу');
      }
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
      const result = finalBuffer.trim();
      setInterimText('');
      if (result) {
        onFinalRef.current(result);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setError('Не вдалося запустити мікрофон');
      setIsListening(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ігноруємо при розмонтуванні
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    interimText,
    error,
    clearError: () => setError(null),
    start,
    stop,
    toggle: isListening ? stop : start,
  };
}
