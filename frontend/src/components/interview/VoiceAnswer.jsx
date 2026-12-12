import React, { useEffect, useRef, useState } from 'react';

// Optional voice input via the Web Speech API. The transcript lands in
// the normal answer box, fully editable, and is never auto-submitted.
// Scoring judges the answer text, not accent or pronunciation.
const VoiceAnswer = ({ question, onTranscript, disabled = false }) => {
  const Recognition = typeof window !== 'undefined'
    ? (window.SpeechRecognition || window.webkitSpeechRecognition)
    : null;
  const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');
  const recognitionRef = useRef(null);

  useEffect(() => () => {
    recognitionRef.current?.stop?.();
    if (canSpeak) window.speechSynthesis.cancel();
  }, [canSpeak]);

  const speakQuestion = () => {
    if (!canSpeak) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(question);
    utterance.lang = 'en-US';
    window.speechSynthesis.speak(utterance);
  };

  const toggleListening = () => {
    if (!Recognition) return;
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    setError('');
    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      let interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (result.isFinal) onTranscript(result[0].transcript.trim());
        else interimText += result[0].transcript;
      }
      setInterim(interimText);
    };
    recognition.onerror = (event) => {
      setListening(false);
      setInterim('');
      setError(event.error === 'not-allowed'
        ? 'Microphone access was blocked. Allow it in your browser settings, or type your answer.'
        : 'Voice input stopped. You can try again or type your answer.');
    };
    recognition.onend = () => {
      setListening(false);
      setInterim('');
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setListening(true);
    } catch {
      setError('Voice input could not start. You can type your answer instead.');
    }
  };

  if (!Recognition && !canSpeak) {
    return (
      <p className="text-[12px] font-semibold text-on-primary-fixed-variant mb-3">
        Voice answers are not supported in this browser. Typing works the same, and scoring judges your answer text, not accent.
      </p>
    );
  }

  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-2">
        {Recognition && (
          <button
            type="button"
            onClick={toggleListening}
            disabled={disabled}
            aria-pressed={listening}
            className={`min-h-[40px] px-3 rounded-lg border text-[12px] font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
              listening
                ? 'bg-red-600 border-red-600 text-white'
                : 'border-primary-fixed-dim text-primary hover:bg-primary-fixed/40'
            }`}
          >
            <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">{listening ? 'stop_circle' : 'mic'}</span>
            {listening ? 'Stop listening' : 'Answer by voice'}
          </button>
        )}
        {canSpeak && (
          <button
            type="button"
            onClick={speakQuestion}
            disabled={disabled}
            className="min-h-[40px] px-3 rounded-lg border border-primary-fixed-dim text-primary hover:bg-primary-fixed/40 text-[12px] font-bold flex items-center gap-1.5 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span aria-hidden="true" className="material-symbols-outlined !text-[18px]">volume_up</span>
            Hear the question
          </button>
        )}
        <span className="text-[12px] font-semibold text-on-primary-fixed-variant">
          {listening
            ? 'Listening. Your words appear in the answer box, edit them before evaluating.'
            : 'Voice is optional. Scoring judges your answer text, not accent.'}
        </span>
      </div>
      {interim && (
        <p aria-live="polite" className="text-[12px] font-semibold text-on-primary-fixed-variant mt-2">
          Hearing: {interim}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[12px] font-bold text-error mt-2">{error}</p>
      )}
    </div>
  );
};

export default VoiceAnswer;
